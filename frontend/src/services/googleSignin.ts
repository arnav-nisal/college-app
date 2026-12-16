export type GoogleSignInErrorInfo = {
  code?: string;
};

export const GOOGLE_STATUS_CODES = {
  SIGN_IN_CANCELLED: "SIGN_IN_CANCELLED",
  IN_PROGRESS: "IN_PROGRESS",
  PLAY_SERVICES_NOT_AVAILABLE: "PLAY_SERVICES_NOT_AVAILABLE",
} as const;

export function isGoogleSignInError(err: unknown): err is GoogleSignInErrorInfo {
  void err;
  return false;
}

export function configureGoogleSignIn(_webClientId: string): void {
  // Native Google Sign-In is unavailable on web.
}

export async function signInWithGoogleNative(options?: {
  forceAccountPicker?: boolean;
}): Promise<string | null> {
  void options;
  return null;
}

export async function signOutGoogleNative(): Promise<void> {
  // No-op on web.
}
