/**
 * Password change screen.
 *
 * - Forced (provisional password of an account created by the administration): the only screen shown,
 *   no way back; once changed, the app opens (RootNavigator switches on the store's flag).
 * - From the profile: change at will, then back to the profile.
 *
 * In both cases the API revokes the sessions and useAuth logs in again with the new password.
 */

import React, { useCallback, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../../hooks/useAuth';
import { useAuthStore } from '../../store/authStore';
import { FormInput } from '../../components/FormInput';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ErrorBanner } from '../../components/ErrorBanner';
import { erreursFormulaire, type FormulaireMotDePasse } from '../../utils/motDePasse';
import { colors, spacing, fontSizes } from '../../config/theme';

export function ChangerMotDePasseScreen(): React.JSX.Element {
  const navigation = useNavigation();
  const force = useAuthStore((s) => s.doitChangerMotDePasse);
  const nom = useAuthStore((s) => s.user?.nom);
  const { changerMotDePasse, logout, isLoading, error, clearError } = useAuth();

  const [ancien, setAncien] = useState('');
  const [nouveau, setNouveau] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [erreurs, setErreurs] = useState<Partial<Record<keyof FormulaireMotDePasse, string>>>({});

  const envoyer = useCallback(async () => {
    const e = erreursFormulaire({ ancien, nouveau, confirmation });
    setErreurs(e);
    if (Object.keys(e).length > 0) return;
    const resultat = await changerMotDePasse(ancien, nouveau);
    if (resultat === 'echec') return;
    if (resultat === 'reconnexion') {
      // The session is closed: the login screen replaces this stack, nothing to go back to.
      Alert.alert('Mot de passe changé', 'Mot de passe changé, reconnectez-vous avec le nouveau.');
      return;
    }
    if (force) return; // forced: the app opens by itself
    Alert.alert('Mot de passe changé', 'Votre nouveau mot de passe est enregistré.');
    if (navigation.canGoBack()) navigation.goBack();
  }, [ancien, nouveau, confirmation, changerMotDePasse, force, navigation]);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {force ? (
          <View style={styles.header}>
            <Text style={styles.title}>Choisissez votre mot de passe</Text>
            <Text style={styles.subtitle}>
              {nom ? `Bienvenue ${nom}. ` : ''}Votre compte a été créé avec un mot de passe provisoire :
              remplacez-le par un mot de passe que vous seul connaissez pour continuer.
            </Text>
          </View>
        ) : null}

        {error ? <ErrorBanner message={error} onDismiss={clearError} /> : null}

        <FormInput
          label={force ? 'Mot de passe provisoire' : 'Mot de passe actuel'}
          value={ancien}
          onChangeText={setAncien}
          error={erreurs.ancien}
          secureTextEntry
          textContentType="password"
          editable={!isLoading}
        />
        <FormInput
          label="Nouveau mot de passe"
          value={nouveau}
          onChangeText={setNouveau}
          error={erreurs.nouveau}
          secureTextEntry
          textContentType="newPassword"
          editable={!isLoading}
        />
        <Text style={styles.regles}>
          Au moins 8 caractères, avec une majuscule, une minuscule et un chiffre.
        </Text>
        <FormInput
          label="Confirmer le nouveau mot de passe"
          value={confirmation}
          onChangeText={setConfirmation}
          error={erreurs.confirmation}
          secureTextEntry
          textContentType="newPassword"
          editable={!isLoading}
        />

        <PrimaryButton
          title={force ? 'Choisir ce mot de passe' : 'Changer mon mot de passe'}
          onPress={() => void envoyer()}
          loading={isLoading}
        />

        {force ? (
          <TouchableOpacity style={styles.deconnexion} onPress={() => void logout()} disabled={isLoading}>
            <Text style={styles.lien}>Se déconnecter</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    flexGrow: 1,
    padding: spacing.lg,
  },
  header: {
    marginBottom: spacing.lg,
  },
  title: {
    fontSize: fontSizes.xl,
    fontWeight: '700',
    color: colors.primary,
    marginBottom: spacing.sm,
  },
  subtitle: {
    fontSize: fontSizes.md,
    color: colors.textSecondary,
    lineHeight: 22,
  },
  regles: {
    fontSize: fontSizes.xs,
    color: colors.textSecondary,
    marginTop: -spacing.sm,
    marginBottom: spacing.md,
  },
  deconnexion: {
    alignItems: 'center',
    marginTop: spacing.lg,
  },
  lien: {
    fontSize: fontSizes.sm,
    color: colors.primary,
    fontWeight: '600',
  },
});
