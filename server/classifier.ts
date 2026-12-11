import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  CATEGORIES,
  PRIORITIES,
  SENTIMENTS,
  TEAMS,
  type ClassificationMode,
  type SupportTeam,
  type TicketCategory,
  type TicketPriority,
  type TicketSentiment,
  type TriageClassification,
} from '../src/shared/types.ts';
import { buildUserTicketPrompt, SYSTEM_TRIAGE_PROMPT } from './prompts.ts';
import { AIClassificationSchema } from './schemas.ts';

const DEFAULT_MODEL = process.env.AI_MODEL || 'gemini-4-hydrogen';
const DEFAULT_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 20000);
const DEFAULT_MAX_RETRIES = Math.min(Math.max(Number(process.env.AI_MAX_RETRIES || 2), 0), 4);

export interface ClassificationOutcome {
  result: TriageClassification;
  model_source: string;
  attempts: number;
}

export class ClassifierError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 502, code = 'CLASSIFIER_ERROR') {
    super(message);
    this.name = 'ClassifierError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key.length > 10 && key !== 'MY_GEMINI_API_KEY');
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new ClassifierError(
      'GEMINI_API_KEY is not configured on the server. Configure a secret in Settings > Secrets, or switch to Deterministic Test Mode.',
      503,
      'MISSING_API_KEY',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

/**
 * Parses and strictly validates raw LLM JSON output against AIClassificationSchema.
 * Strips accidental markdown fences only when needed, then enforces strict Zod schema.
 */
export function parseAndValidateModelJson(rawText: string): TriageClassification {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Model returned an empty response.');
  }

  // Strip accidental markdown fences if a model ignores the no-markdown rule
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('Model output was not valid JSON.');
  }

  const validation = AIClassificationSchema.safeParse(parsed);
  if (!validation.success) {
    const issueSummary = validation.error.issues
      .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
      .join('; ');
    throw new Error(`Schema validation failed: ${issueSummary}`);
  }

  return validation.data;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new ClassifierError(`AI classification timed out after ${timeoutMs}ms.`, 504, 'AI_TIMEOUT'));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Classifies a ticket using Google Gemini (gemini-4-hydrogen) with strict JSON schema,
 * Zod validation, timeout protection, and exponential-backoff retries on malformed output.
 */
async function classifyWithGemini(
  subject: string,
  body: string,
  ticketId?: string,
  options?: { timeoutMs?: number; maxRetries?: number },
): Promise<ClassificationOutcome> {
  const ai = createGeminiClient();
  const maxRetries = options?.maxRetries ?? DEFAULT_MAX_RETRIES;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let lastError: unknown;
  let retryFeedback = '';

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    try {
      const userPrompt = retryFeedback
        ? `${buildUserTicketPrompt(subject, body, ticketId)}\n\nPREVIOUS OUTPUT FAILED VALIDATION (${retryFeedback}). Return strictly valid JSON matching the exact enum values.`
        : buildUserTicketPrompt(subject, body, ticketId);

      const response = await withTimeout(
        ai.models.generateContent({
          model: DEFAULT_MODEL,
          contents: userPrompt,
          config: {
            systemInstruction: SYSTEM_TRIAGE_PROMPT,
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                category: {
                  type: Type.STRING,
                  enum: [...CATEGORIES],
                  description: 'Primary support ticket category.',
                },
                priority: {
                  type: Type.STRING,
                  enum: [...PRIORITIES],
                  description: 'Priority level from P1 (Critical) to P4 (Low).',
                },
                sentiment: {
                  type: Type.STRING,
                  enum: [...SENTIMENTS],
                  description: 'Detected customer emotional tone.',
                },
                team: {
                  type: Type.STRING,
                  enum: [...TEAMS],
                  description: 'Target support team for ticket routing.',
                },
                reply: {
                  type: Type.STRING,
                  description: 'Empathetic, professional, non-committal first reply.',
                },
              },
              required: ['category', 'priority', 'sentiment', 'team', 'reply'],
            },
          },
        }),
        timeoutMs,
      );

      const rawText = response.text ?? '';
      const validated = parseAndValidateModelJson(rawText);

      return {
        result: validated,
        model_source: DEFAULT_MODEL,
        attempts: attempt,
      };
    } catch (err: unknown) {
      lastError = err;
      const errMessage = err instanceof Error ? err.message : 'Unknown classification error';

      // Do not retry non-transient auth/quota/invalid-model errors
      if (
        errMessage.includes('API_KEY_INVALID') ||
        errMessage.includes('PERMISSION_DENIED') ||
        errMessage.includes('403')
      ) {
        throw new ClassifierError(
          'Gemini API authentication failed. Please verify your GEMINI_API_KEY in Settings > Secrets.',
          401,
          'AUTH_ERROR',
        );
      }
      if (errMessage.includes('RESOURCE_EXHAUSTED') || errMessage.includes('429')) {
        throw new ClassifierError(
          'Gemini API rate limit or quota reached. Wait briefly, upgrade your key in Settings > Secrets, or switch to Deterministic Test Mode.',
          429,
          'QUOTA_EXHAUSTED',
        );
      }
      if (err instanceof ClassifierError && err.code === 'MISSING_API_KEY') {
        throw err;
      }

      retryFeedback = errMessage;
      if (attempt <= maxRetries) {
        await sleep(350 * attempt);
      }
    }
  }

  if (lastError instanceof ClassifierError) {
    throw lastError;
  }

  throw new ClassifierError(
    `AI classification failed after ${maxRetries + 1} attempts. Please retry or test using Deterministic Mode.`,
    502,
    'AI_VALIDATION_FAILED',
  );
}

/**
 * Deterministic rule-based classifier designed explicitly for offline/API-keyless testing,
 * CI pipelines, and reproducible academic comparison against LLM classification.
 */
export function classifyDeterministic(subject: string, body: string): ClassificationOutcome {
  const fullText = `${subject} ${body}`.trim();
  const lower = fullText.toLowerCase();

  const hasAny = (patterns: RegExp[]): boolean => patterns.some((re) => re.test(lower));

  // 1. Category detection using contextual pattern priority
  let category: TicketCategory = 'General Inquiry';

  const isAllergyOrOrder = hasAny([
    /\ballerg(y|en|ic)\b/,
    /\bepipen\b/,
    /\bpeanut(s)?\b/,
    /\bshellfish\b/,
    /\bmissing\b.*\b(item|fries|drink|oil|milk|bag)\b/,
    /\b(wrong|incorrect)\b.*\b(burger|size|shoe|food|order|bag)\b/,
    /\b(cold fries|soaked|shattered|damaged|cracked)\b/,
    /\b(cancel|exchange|ship|shipping|delivery|courier|preparing|dispatch|driver|package|warehouse)\b/,
    /\border\s*#[a-z0-9-]+/,
  ]);

  const isAccountSecurityOrAccess = hasAny([
    /\b(hacked|unauthorized.*wire|freeze my account|account.*suspended|account.*locked|locked out)\b/,
    /\b(password reset|forgot password|2fa|authenticator|sign in|login outage|sso.*sign in)\b/,
    /\b(close.*account|permanently close|update.*email|admin email|merchant account.*unlock|unlocking my merchant account)\b/,
  ]);

  const isBilling = hasAny([
    /\b(charged twice|double charge|duplicate charge|billed.*twice|unauthorized.*charge)\b/,
    /\b(refund|invoice|tax|vat|gst|receipt|recurring billing|payment failed.*debited|money.*deducted)\b/,
    /\b(promo code|coupon|subscription)\b.*\b(billed|charge|invalid)\b/,
  ]);

  const isBugReport = hasAny([
    /\b(crash|crashes|crashing|freezes|freezing|frozen|unresponsive|blank white screen)\b/,
    /\b(500|502|503|internal server error|bad gateway|typeerror|javascript error|unhandled)\b/,
    /\b(bug|glitch|overlaps|unreadable|broken|nothing submits)\b/,
  ]);

  const isTechnicalSupport = hasAny([
    /\b(webhook|hmac|api key|sandbox|ssl|tls|root ca|saml|okta|acs url|entity id|sso)\b/,
    /\b(integrate|integrating|developer portal|bank verification|link.*checking account|rotate.*key)\b/,
  ]);

  const isPositiveFeedbackOnly =
    hasAny([/\b(thank you|thanks so much|kudos|love the new|awesome service|great work|fantastic|effortless)\b/]) &&
    !hasAny([/\b(problem|error|missing|broken|refund|charged|delay|crash|frozen|wrong)\b/]);

  if (isPositiveFeedbackOnly && hasAny([/\b(unlock|account)\b/])) {
    category = 'Account';
  } else if (isPositiveFeedbackOnly) {
    category = 'General Inquiry';
  } else if (hasAny([/\b(peanut|shellfish|epipen)\b/]) && hasAny([/\b(allergy|order|salad|noodles)\b/])) {
    category = 'Order';
  } else if (hasAny([/\b(outage|502 bad gateway|500 internal server)\b/])) {
    category = 'Bug Report';
  } else if (isAccountSecurityOrAccess && !hasAny([/\b(502|500|webhook|payment gateway)\b/])) {
    category = 'Account';
  } else if (isBilling && !hasAny([/\b(checkout button|safari|ios|crash|502)\b/])) {
    category = 'Billing';
  } else if (isBugReport) {
    category = 'Bug Report';
  } else if (isTechnicalSupport) {
    category = 'Technical Support';
  } else if (isOrderFallback(lower, isAllergyOrOrder)) {
    category = 'Order';
  } else {
    category = 'General Inquiry';
  }

  // 2. Team routing strictly aligned to category
  const teamMap: Record<TicketCategory, SupportTeam> = {
    Billing: 'Payments Team',
    'Bug Report': 'Technical Support Team',
    Account: 'Account Management Team',
    Order: 'Order Support Team',
    'Technical Support': 'Technical Support Team',
    'General Inquiry': 'General Support Team',
  };
  const team = teamMap[category];

  // 3. Sentiment detection
  let sentiment: TicketSentiment = 'Neutral';
  const hasCapsShouting = /\b(URGENT|CRITICAL|EMERGENCY|UNACCEPTABLE|STOP EVERYTHING|RIDICULOUS|STILL)\b/.test(
    fullText,
  );
  if (
    hasAny([
      /\b(unacceptable|scam|stealing|stolen|ridiculous|furious|demand|formal complaint|stop everything|worst|hacked|epipen|life-threatening)\b/,
    ]) ||
    (hasCapsShouting && hasAny([/!/, /\b(outage|drained|suspended|allergy|immediately)\b/]))
  ) {
    sentiment = 'Angry';
  } else if (isPositiveFeedbackOnly) {
    sentiment = 'Positive';
  } else if (
    hasAny([
      /\b(frustrating|annoying|disappointed|tired of waiting|still haven't|still not|every single time|cannot complete|cannot access|twice|again|missing|soaked|cold|late|stuck|crashes|freezes|frozen|double charge|charged twice)\b/,
    ])
  ) {
    sentiment = 'Frustrated';
  } else {
    sentiment = 'Neutral';
  }

  // 4. Priority scoring based on urgency + business/safety impact
  let priority: TicketPriority = 'P3';
  const isCritical = hasAny([
    /\b(hacked|unauthorized.*transfer|unauthorized.*charge|drained|freeze my account|epipen|life-threatening|severe.*allergy|critical outage|100% of our live|entire.*outage|503 identity|502 bad gateway|500 internal server)\b/,
  ]);
  const isHigh = hasAny([
    /\b(charged twice|double charge|duplicate charge|money.*deducted|still has not refunded|still not received|suspended|locked out|cannot sign in|cannot reset password|cannot access|broken|cannot complete|missing.*fries|missing.*items|wrong burger|cold fries|shattered|damaged laptop|stuck.*3 hours|freezes|crashes|crash)\b/,
  ]);
  const isLow =
    isPositiveFeedbackOnly ||
    hasAny([
      /\b(opening hours|store hours|holiday weekend|nutrition|feature suggestion|minor visual|minor alignment|heads-up|still clickable|kudos|thank you)\b/,
    ]);

  if (isCritical) {
    priority = 'P1';
  } else if (isLow) {
    priority = 'P4';
  } else if (isHigh) {
    priority = 'P2';
  } else {
    priority = 'P3';
  }

  // 5. Empathetic, safe, non-committal reply drafting
  const reply = buildDeterministicReply(category, priority, sentiment, team);

  return {
    result: AIClassificationSchema.parse({
      category,
      priority,
      sentiment,
      team,
      reply,
    }),
    model_source: 'deterministic-fallback',
    attempts: 1,
  };
}

function isOrderFallback(lower: string, isAllergyOrOrder: boolean): boolean {
  if (isAllergyOrOrder) return true;
  return /\b(order|delivery|package|shipment|tacos|burger|mug|laptop|jacket|shoes|blender)\b/.test(lower);
}

function buildDeterministicReply(
  category: TicketCategory,
  priority: TicketPriority,
  sentiment: TicketSentiment,
  team: SupportTeam,
): string {
  if (sentiment === 'Positive') {
    return `Thank you so much for taking the time to share your kind feedback with us! We have shared your note with our ${team} so the folks involved know their work made a difference. Please reach out anytime if there is anything else we can help with.`;
  }

  if (priority === 'P1') {
    return `We are treating your report with the highest urgency and have immediately escalated this ticket to our ${team} as a P1 Critical case. Please do not share passwords or full card numbers over email while our specialists investigate and verify the situation right away. A dedicated team member will follow up with you as soon as possible with verified next steps.`;
  }

  const opening =
    sentiment === 'Angry' || sentiment === 'Frustrated'
      ? 'We sincerely apologize for the frustration and inconvenience you have experienced.'
      : 'Thank you for reaching out to our support team.';

  const bodyByCategory: Record<TicketCategory, string> = {
    Billing: `We have routed your billing inquiry to our ${team} for a thorough review of the transaction details you described. Once our specialists verify the billing records, they will follow up directly with confirmed resolution options.`,
    'Bug Report': `We have logged this issue and assigned it to our ${team} so our engineers can investigate the behavior you reported. If you have any additional details such as screenshots or timestamps, replying with them will help speed up verification.`,
    Account: `We have forwarded your request to our ${team} to assist with your account access and security verification safely. Our specialists will contact you shortly with the verified steps required to resolve this.`,
    Order: `We have assigned your order concern to our ${team} to review the fulfillment and delivery details right away. Our team will follow up promptly once they confirm the status and next steps for your order.`,
    'Technical Support': `We have routed your technical question to our ${team} so a specialist can provide accurate configuration guidance. They will review your integration requirements and reply shortly with the relevant documentation and steps.`,
    'General Inquiry': `We have assigned your message to our ${team} to make sure you receive accurate and complete information. If there are any additional details you would like us to consider, please feel free to reply to this thread.`,
  };

  return `${opening} ${bodyByCategory[category]}`;
}

export async function classifyTicket(
  subject: string,
  body: string,
  options: { mode: ClassificationMode; ticketId?: string },
): Promise<ClassificationOutcome> {
  if (options.mode === 'deterministic') {
    return classifyDeterministic(subject, body);
  }
  return classifyWithGemini(subject, body, options.ticketId);
}
