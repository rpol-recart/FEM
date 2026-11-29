import { GoogleGenAI } from '@google/genai';
import { BACKEND_CONFIG } from '../config';

export const GEMINI_MODEL = BACKEND_CONFIG.geminiModel;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY не настроен на сервере. Проверьте ключ в панели Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': BACKEND_CONFIG.userAgent,
      },
    },
  });
}

export function extractGeminiErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|403|401/i.test(raw)) {
    return {
      status: 403,
      message: 'Ошибка доступа к Gemini API. Проверьте ключ GEMINI_API_KEY в Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(raw)) {
    return {
      status: 429,
      message: 'Превышена квота запросов Gemini API (429). Повторите попытку через несколько секунд.',
    };
  }
  if (/NOT_FOUND|404/i.test(raw)) {
    return {
      status: 404,
      message: `Модель ${GEMINI_MODEL} недоступна: ${raw}`,
    };
  }
  return {
    status: 500,
    message: raw || 'Внутренняя ошибка LLM-агента',
  };
}
