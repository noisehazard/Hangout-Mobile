import Constants from 'expo-constants';
import * as Device from 'expo-device';

import { ErrorReport, setErrorReporter } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export const MAX_MESSAGE_LENGTH = 500;

/**
 * Error messages are written by whatever threw, and the global handler catches
 * everything. A network or PostgREST failure can carry a URL with an access
 * token in it, an email address the user typed, or a bearer token from a
 * header dump. Those land in `client_errors` and are forwarded to the
 * operator's alert channel, so they get stripped here, before the insert,
 * rather than being trusted not to appear.
 *
 * Deliberately blunt: over-redacting a diagnostic is cheap, leaking a session
 * token into a log table is not.
 */
const REDACTIONS: { pattern: RegExp; label: string }[] = [
  // JWTs — Supabase access and refresh tokens are the real target here.
  { pattern: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]+/g, label: '[jwt]' },
  // Anything presented as a bearer credential.
  { pattern: /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, label: 'Bearer [redacted]' },
  // Credential-bearing query parameters.
  {
    pattern: /([?&](?:access_token|refresh_token|apikey|api_key|token|code)=)[^&\s]+/gi,
    label: '$1[redacted]',
  },
  // Expo push tokens address a specific device.
  { pattern: /Expo(?:nent)?PushToken\[[^\]]+\]/g, label: '[push-token]' },
  { pattern: /[\w.+-]+@[\w-]+\.[\w.-]+/g, label: '[email]' },
];

export function redact(message: string): string {
  return REDACTIONS.reduce((out, r) => out.replace(r.pattern, r.label), message);
}

export type ErrorRow = {
  profile_id: string | null;
  tag: string;
  code: string | null;
  message: string | null;
  fatal: boolean;
  app_version: string | null;
  os_name: string | null;
  os_version: string | null;
  device_model: string | null;
};

const APP_VERSION = Constants.expoConfig?.version ?? null;
const OS_NAME = Device.osName ?? null;
const OS_VERSION = Device.osVersion ?? null;
const DEVICE_MODEL = Device.modelName ?? null;

export function buildErrorRow(
  report: ErrorReport & { fatal?: boolean },
  profileId: string | null,
): ErrorRow {
  return {
    profile_id: profileId,
    tag: report.tag,
    code: report.code,
    message: report.message === null ? null : redact(report.message).slice(0, MAX_MESSAGE_LENGTH),
    fatal: report.fatal ?? false,
    app_version: APP_VERSION,
    os_name: OS_NAME,
    os_version: OS_VERSION,
    device_model: DEVICE_MODEL,
  };
}

export function reportError(report: ErrorReport & { fatal?: boolean }): void {
  void (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const profileId = data.session?.user.id ?? null;
      if (!profileId) return;
      await supabase.from('client_errors').insert(buildErrorRow(report, profileId));
    } catch (e) {
      console.warn('[telemetry] failed to log error', e);
    }
  })();
}

declare const ErrorUtils:
  | {
      getGlobalHandler(): (error: Error, isFatal?: boolean) => void;
      setGlobalHandler(handler: (error: Error, isFatal?: boolean) => void): void;
    }
  | undefined;

export function installErrorReporting(): void {
  setErrorReporter(reportError);

  if (typeof ErrorUtils === 'undefined') return;
  const previous = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    reportError({
      tag: 'unhandled',
      code: null,
      message: error?.message ?? String(error),
      fatal: true,
    });
    previous(error, isFatal);
  });
}
