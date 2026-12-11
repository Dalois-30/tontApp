/**
 * Shown instead of AppStack while the account has its provisional password: a single screen, no way
 * back into the app until the user has chosen their own password.
 */

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ChangerMotDePasseScreen } from '../screens/app/ChangerMotDePasseScreen';
import type { MotDePasseStackParamList } from './types';
import { colors } from '../config/theme';

const Stack = createNativeStackNavigator<MotDePasseStackParamList>();

export function MotDePasseStack(): React.JSX.Element {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.primary },
        headerTintColor: colors.textOnPrimary,
        headerTitleStyle: { fontWeight: '600' },
        contentStyle: { backgroundColor: colors.background },
        headerBackVisible: false,
        gestureEnabled: false,
      }}
    >
      <Stack.Screen
        name="ChangerMotDePasseForce"
        component={ChangerMotDePasseScreen}
        options={{ title: 'Nouveau mot de passe' }}
      />
    </Stack.Navigator>
  );
}
