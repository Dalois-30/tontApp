/**
 * Root navigator that switches between AuthStack and AppStack
 * based on authentication state.
 *
 * Also handles:
 * - Store hydration from SecureStore on startup
 * - Loading splash while hydrating
 * - Forced password change (provisional password) before AppStack
 */

import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { useAuthStore } from '../store/authStore';
import { AuthStack } from './AuthStack';
import { AppStack } from './AppStack';
import { MotDePasseStack } from './MotDePasseStack';
import { colors } from '../config/theme';

export function RootNavigator(): React.JSX.Element {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const doitChangerMotDePasse = useAuthStore((s) => s.doitChangerMotDePasse);
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  if (!isHydrated) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer>
      {/* A provisional password opens only the change screen, with no way into the app. */}
      {!isAuthenticated ? <AuthStack /> : doitChangerMotDePasse ? <MotDePasseStack /> : <AppStack />}
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background,
  },
});
