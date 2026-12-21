export interface RummageConfig {
  defaultPerPage: number;
  defaultTheme: 'bootstrap';
  defaultMaxPageLinks: number;
}

export function resolveSystemConfig<T>(
  value: { system: string } | T,
  defaultValue: T,
): T | string {
  if (
    value !== null &&
    typeof value === 'object' &&
    'system' in value &&
    typeof (value as { system: unknown }).system === 'string'
  ) {
    const envName = (value as { system: string }).system;
    return process.env[envName] || defaultValue;
  }
  return value as T;
}

export const rummageConfig: RummageConfig = {
  defaultPerPage: Number(process.env.RUMMAGE_DEFAULT_PER_PAGE || 5),
  defaultTheme: 'bootstrap',
  defaultMaxPageLinks: Number(process.env.RUMMAGE_MAX_PAGE_LINKS || 5),
};
