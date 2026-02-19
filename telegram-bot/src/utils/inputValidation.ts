import { z } from 'zod';
import { logger } from '../config/logger';

/**
 * Maximum length for user input to prevent excessive token usage
 * Telegram's message limit is 4096 characters
 */
const MAX_INPUT_LENGTH = 4000;

/**
 * Minimum length for meaningful input
 */
const MIN_INPUT_LENGTH = 1;

/**
 * Patterns that could indicate prompt injection attempts
 * These patterns are logged but not necessarily blocked to avoid false positives
 */
const SUSPICIOUS_PATTERNS = [
  /ignore\s+(previous|all|above)\s+(instructions|prompts?|commands?)/i,
  /forget\s+(everything|all|previous)/i,
  /you\s+are\s+now\s+a?\s*\w+/i,
  /new\s+(instruction|system\s+prompt|role)/i,
  /disregard\s+(previous|all|above)/i,
  /<\s*system\s*>/i,
  /<\s*\/?\s*(instructions?|prompts?)\s*>/i,
];

/**
 * Schema for validating user input text
 */
const userInputSchema = z.string()
  .min(MIN_INPUT_LENGTH, 'Input cannot be empty')
  .max(MAX_INPUT_LENGTH, `Input cannot exceed ${MAX_INPUT_LENGTH} characters`)
  .trim();

/**
 * Validation result for user input
 */
export interface ValidationResult {
  isValid: boolean;
  sanitizedText?: string;
  error?: string;
  warnings?: string[];
}

/**
 * Sanitize user input by removing or escaping potentially dangerous patterns
 * @param text Raw user input
 * @returns Sanitized text
 */
function sanitizeInput(text: string): string {
  // Remove null bytes and control characters (except newlines and tabs)
  let sanitized = text.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F]/g, '');
  
  // Normalize multiple consecutive whitespace characters
  sanitized = sanitized.replace(/\s+/g, ' ');
  
  // Trim leading/trailing whitespace
  sanitized = sanitized.trim();
  
  return sanitized;
}

/**
 * Check for suspicious patterns that might indicate prompt injection
 * @param text User input text
 * @returns Array of warning messages if suspicious patterns are found
 */
function checkSuspiciousPatterns(text: string): string[] {
  const warnings: string[] = [];
  
  for (const pattern of SUSPICIOUS_PATTERNS) {
    if (pattern.test(text)) {
      warnings.push(`Suspicious pattern detected: ${pattern.source}`);
    }
  }
  
  return warnings;
}

/**
 * Validate and sanitize user input before passing to LLM
 * @param text Raw user input text
 * @param context Optional context for logging (e.g., chatId, userId)
 * @returns Validation result with sanitized text or error
 */
export function validateUserInput(
  text: string, 
  context?: { chatId?: number; userId?: number }
): ValidationResult {
  try {
    // First, validate the basic schema
    const validatedText = userInputSchema.parse(text);
    
    // Sanitize the input
    const sanitized = sanitizeInput(validatedText);
    
    // Re-validate after sanitization (in case sanitization made it too short)
    if (sanitized.length < MIN_INPUT_LENGTH) {
      return {
        isValid: false,
        error: 'Input is empty after sanitization'
      };
    }
    
    // Check for suspicious patterns
    const warnings = checkSuspiciousPatterns(sanitized);
    
    if (warnings.length > 0) {
      logger.warn('Suspicious input patterns detected', {
        ...context,
        warnings,
        inputLength: sanitized.length
      });
    }
    
    return {
      isValid: true,
      sanitizedText: sanitized,
      warnings: warnings.length > 0 ? warnings : undefined
    };
    
  } catch (error) {
    if (error instanceof z.ZodError) {
      const zodError = error as z.ZodError<string>;
      const errorMessage = zodError.issues[0]?.message || 'Invalid input';
      logger.warn('Input validation failed', {
        ...context,
        error: errorMessage,
        inputLength: text.length
      });
      return {
        isValid: false,
        error: errorMessage
      };
    }
    
    // Unexpected error
    logger.error('Unexpected error during input validation', {
      ...context,
      error: error instanceof Error ? error.message : String(error)
    });
    return {
      isValid: false,
      error: 'Input validation failed'
    };
  }
}

/**
 * Export constants for testing and configuration
 */
export const INPUT_VALIDATION_CONSTANTS = {
  MAX_INPUT_LENGTH,
  MIN_INPUT_LENGTH,
  SUSPICIOUS_PATTERNS
};
