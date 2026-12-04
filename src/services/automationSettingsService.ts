export const DEFAULT_MINIMUM_AUTOMATED_SHIFT_MINUTES = 120;
export const MINIMUM_AUTOMATED_SHIFT_MINUTES = 30;
export const MAXIMUM_AUTOMATED_SHIFT_MINUTES = 8 * 60;
export const AUTOMATED_SHIFT_INCREMENT_MINUTES = 30;

export function isValidMinimumAutomatedShiftMinutes(value: unknown): value is number {
    return Number.isInteger(value) &&
        (value as number) >= MINIMUM_AUTOMATED_SHIFT_MINUTES &&
        (value as number) <= MAXIMUM_AUTOMATED_SHIFT_MINUTES &&
        (value as number) % AUTOMATED_SHIFT_INCREMENT_MINUTES === 0;
}
