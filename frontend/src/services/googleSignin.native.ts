import {
  GoogleSignin,
  isErrorWithCode,
  statusCodes,
} from "@react-native-google-signin/google-signin";

export const GOOGLE_STATUS_CODES = statusCodes;

export function isGoogleSignInError(
  err: unknown
): err is { code: string } {
  return isErrorWithCode(err);
}

export function configureGoogleSignIn(webClientId: string): void {
  GoogleSignin.configure({
    webClientId,
    hostedDomain: "despu.edu.in",
    offlineAccess: false,
  });
}

export async function signInWithGoogleNative(options?: {
  forceAccountPicker?: boolean;
}): Promise<string | null> {
  await GoogleSignin.hasPlayServices({
    showPlayServicesUpdateDialog: true,
  });

  if (options?.forceAccountPicker) {
    try {
      await GoogleSignin.signOut();
    } catch {
      // Ignore if not previously signed in
    }
  }

  const signInResult = await GoogleSignin.signIn();
  const idToken =
    signInResult.data?.idToken ||
    (signInResult as unknown as { idToken?: string }).idToken ||
    null;
  return idToken;
}

export async function signOutGoogleNative(): Promise<void> {
  await GoogleSignin.signOut();
}
