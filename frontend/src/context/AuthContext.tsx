import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Platform } from "react-native";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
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
import {
  clearBackupStatusCache,
  clearDecryptedTextCache,
} from "../services/chatCrypto";
import { clearChatCache, initChatDb } from "../services/chatDb";
import {
  registerForPushNotificationsAsync,
  unregisterChatPushNotifications,
} from "../services/chatPush";
import { chatSocket } from "../services/chatSocket";

function getGoogleSignin(): typeof GoogleSignin | null {
  if (Platform.OS === "web") {
    return null;
  }
  return GoogleSignin;
}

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
    const googleSignin = getGoogleSignin();
    if (webClientId && googleSignin) {
      try {
        googleSignin.configure({
          webClientId,
          hostedDomain: "despu.edu.in",
          offlineAccess: false,
        });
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

      const googleSignin = getGoogleSignin();
      if (!idToken && googleSignin) {
        await googleSignin.hasPlayServices();
        const signInResult = await googleSignin.signIn();
        // In @react-native-google-signin/google-signin v13+, idToken is in data.idToken
        idToken =
          signInResult.data?.idToken ||
          (signInResult as unknown as { idToken?: string }).idToken;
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

  const signOut = useCallback(async (): Promise<void> => {
    chatSocket.disconnect();
    await Promise.allSettled([
      unregisterChatPushNotifications(),
      clearChatCache(),
    ]);
    clearDecryptedTextCache();
    clearBackupStatusCache();
    await removeStoredToken();
    setUser(null);
    setToken(null);

    const googleSignin = getGoogleSignin();
    if (googleSignin) {
      try {
        await googleSignin.signOut();
      } catch {
        // Ignore signout error if session already revoked
      }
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
