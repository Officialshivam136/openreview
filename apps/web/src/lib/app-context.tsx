'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { UI_DICTIONARY, type PublicUser, type SupportedLocale, type UiDictionary } from '@openreview/shared';
import { apiFetch, clearStoredTokens, getStoredTokens, setStoredTokens } from './api';

interface AppContextValue {
  user: PublicUser | null;
  authLoading: boolean;
  locale: SupportedLocale;
  dict: UiDictionary;
  setLocale: (next: SupportedLocale) => void;
  setSession: (accessToken: string, refreshToken: string, user: PublicUser) => void;
  refreshUser: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);
const LOCALE_STORAGE_KEY = 'openreview.locale';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [locale, setLocaleState] = useState<SupportedLocale>('en');

  useEffect(() => {
    const savedLocale = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (savedLocale === 'en' || savedLocale === 'hi') {
      setLocaleState(savedLocale);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const { accessToken } = getStoredTokens();
    if (!accessToken) {
      setUser(null);
      setAuthLoading(false);
      return;
    }
    try {
      const me = await apiFetch<PublicUser>('/auth/me', { auth: true });
      setUser(me);
      if (me.preferredLocale === 'en' || me.preferredLocale === 'hi') {
        setLocaleState(me.preferredLocale);
        window.localStorage.setItem(LOCALE_STORAGE_KEY, me.preferredLocale);
      }
    } catch {
      clearStoredTokens();
      setUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const setLocale = useCallback((next: SupportedLocale) => {
    setLocaleState(next);
    window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
  }, []);

  const setSession = useCallback((accessToken: string, refreshToken: string, nextUser: PublicUser) => {
    setStoredTokens(accessToken, refreshToken);
    setUser(nextUser);
    if (nextUser.preferredLocale === 'en' || nextUser.preferredLocale === 'hi') {
      setLocale(nextUser.preferredLocale);
    }
  }, [setLocale]);

  const signOut = useCallback(async () => {
    const { refreshToken } = getStoredTokens();
    if (refreshToken) {
      try {
        await apiFetch('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken }),
        });
      } catch {
        // Ignore logout network error and clear local tokens cleanly.
      }
    }
    clearStoredTokens();
    setUser(null);
  }, []);

  return (
    <AppContext.Provider
      value={{
        user,
        authLoading,
        locale,
        dict: UI_DICTIONARY[locale],
        setLocale,
        setSession,
        refreshUser,
        signOut,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider.');
  }
  return ctx;
}
