import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  configureGoogleSignIn,
  signInWithGoogleNative,
  signOutGoogleNative,
} from "../services/googleSignin";
import {
  completeOnboarding,
  getCurrentUser,
  getStoredToken,
  loginAsDemoFaculty,
  loginWithGoogle,
  removeStoredToken,
  saveStoredToken,
} from "../services/api";
import { OnboardingPayload, User } from "../types/auth";
import { clearChatCache, initChatDb } from "../services/chatDb";
import {
  registerForPushNotificationsAsync,
  unregisterChatPushNotifications,
} from "../services/chatPush";
import { chatSocket } from "../services/chatSocket";

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  signInWithGoogle: (
    portal?: "student" | "faculty",
    explicitIdToken?: string
  ) => Promise<User>;
  signInAsDemoFaculty: (resetOnboarding?: boolean) => Promise<User>;
  updateProfile: (payload: OnboardingPayload) => Promise<User>;
  setDmEnabledLocal: (enabled: boolean) => void;
  setHideNotificationPreviewsLocal: (hidden: boolean) => void;
  setSilenceStudentNotificationsLocal: (enabled: boolean) => void;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<User | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Initialize Google Sign In configuration
  useEffect(() => {
    const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    if (webClientId) {
      try {
        configureGoogleSignIn(webClientId);
      } catch (err) {
        console.warn("GoogleSignin.configure failed:", err);
      }
    }
  }, []);

  // Validate stored token on startup
  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const currentUser = await getCurrentUser();
      setUser(currentUser);
      return currentUser;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const checkSession = async () => {
      try {
        const storedToken = await getStoredToken();
        if (!storedToken) {
          if (isMounted) {
            setUser(null);
            setToken(null);
          }
          return;
        }
        const currentUser = await getCurrentUser();
        if (isMounted) {
          setToken(storedToken);
          setUser(currentUser);
          void registerForPushNotificationsAsync();
        }
      } catch (err: unknown) {
        const status = (err as { status?: number })?.status;
        if (status === 401) {
          await removeStoredToken();
        }
        if (isMounted) {
          setUser(null);
          setToken(null);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    checkSession();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (user && token && user.is_profile_complete) {
      const rafId = requestAnimationFrame(() => {
        void initChatDb();
        chatSocket.connect(token, user.id);
        void registerForPushNotificationsAsync();
      });
      return () => cancelAnimationFrame(rafId);
    }
    if (!user) {
      chatSocket.disconnect();
    }
    return undefined;
  }, [user, token]);

  const signInWithGoogle = useCallback(
    async (
      portal: "student" | "faculty" = "student",
      explicitIdToken?: string
    ): Promise<User> => {
      let idToken = explicitIdToken;

      if (!idToken) {
        idToken = (await signInWithGoogleNative()) ?? undefined;
      }

      if (!idToken) {
        throw new Error("Unable to obtain Google ID Token.");
      }

      const tokenResponse = await loginWithGoogle(idToken, portal);
      await saveStoredToken(tokenResponse.access_token);
      setToken(tokenResponse.access_token);
      setUser(tokenResponse.user);
      void registerForPushNotificationsAsync();
      return tokenResponse.user;
    },
    []
  );

  const signInAsDemoFaculty = useCallback(
    async (resetOnboarding = false): Promise<User> => {
      const tokenResponse = await loginAsDemoFaculty(resetOnboarding);
      await saveStoredToken(tokenResponse.access_token);
      setToken(tokenResponse.access_token);
      setUser(tokenResponse.user);
      void registerForPushNotificationsAsync();
      return tokenResponse.user;
    },
    []
  );

  const updateProfile = useCallback(
    async (payload: OnboardingPayload): Promise<User> => {
      const updatedUser = await completeOnboarding(payload);
      setUser(updatedUser);
      return updatedUser;
    },
    []
  );

  const setDmEnabledLocal = useCallback((enabled: boolean) => {
    setUser((prev) => (prev ? { ...prev, dm_enabled: enabled } : prev));
  }, []);

  const setHideNotificationPreviewsLocal = useCallback((hidden: boolean) => {
    setUser((prev) =>
      prev ? { ...prev, hide_notification_previews: hidden } : prev
    );
  }, []);

  const setSilenceStudentNotificationsLocal = useCallback((enabled: boolean) => {
    setUser((prev) =>
      prev
        ? { ...prev, silence_student_notifications_after_hours: enabled }
        : prev
    );
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    chatSocket.disconnect();
    await Promise.allSettled([
      unregisterChatPushNotifications(),
      clearChatCache(),
    ]);
    await removeStoredToken();
    setUser(null);
    setToken(null);

    try {
      await signOutGoogleNative();
    } catch {
      // Ignore signout error if session already revoked
    }
  }, []);

  const contextValue = useMemo<AuthContextType>(
    () => ({
      user,
      token,
      isLoading,
      signInWithGoogle,
      signInAsDemoFaculty,
      updateProfile,
      setDmEnabledLocal,
      setHideNotificationPreviewsLocal,
      setSilenceStudentNotificationsLocal,
      signOut,
      refreshUser,
    }),
    [
      user,
      token,
      isLoading,
      signInWithGoogle,
      signInAsDemoFaculty,
      updateProfile,
      setDmEnabledLocal,
      setHideNotificationPreviewsLocal,
      setSilenceStudentNotificationsLocal,
      signOut,
      refreshUser,
    ]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
