import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSession } from "../../ctx";
import { updateUserEmail, updateUserPassword } from "../../lib/adminApi";

type SettingsDialog = "email" | "password" | null;

export default function Settings() {
  const { currentUser, updateCurrentUser } = useSession();
  const [dialog, setDialog] = useState<SettingsDialog>(null);
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeatedPassword, setRepeatedPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [formError, setFormError] = useState("");

  function openDialog(nextDialog: Exclude<SettingsDialog, null>) {
    setEmail("");
    setCurrentPassword("");
    setNewPassword("");
    setRepeatedPassword("");
    setFormError("");
    setMessage("");
    setDialog(nextDialog);
  }

  function closeDialog() {
    if (saving) return;
    setDialog(null);
  }

  async function saveEmail() {
    if (!currentUser) return;
    const nextEmail = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(nextEmail)) {
      setFormError("Enter a valid email address.");
      return;
    }

    setSaving(true);
    setFormError("");
    try {
      const updatedUser = await updateUserEmail(currentUser.id, nextEmail);
      updateCurrentUser(updatedUser);
      setDialog(null);
      setMessage("Your email address has been updated.");
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Email could not be updated.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function savePassword() {
    if (!currentUser) return;
    if (!currentPassword || !newPassword || !repeatedPassword) {
      setFormError("Complete all password fields.");
      return;
    }
    if (newPassword !== repeatedPassword) {
      setFormError("The new passwords do not match.");
      return;
    }

    setSaving(true);
    setFormError("");
    try {
      await updateUserPassword(currentUser.id, currentPassword, newPassword);
      setDialog(null);
      setMessage("Your password has been updated.");
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Password could not be updated.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.kicker}>ACCOUNT</Text>
        <Text style={styles.heading}>Settings</Text>
        <Text style={styles.intro}>
          Manage the email address and password for your account.
        </Text>

        <View style={styles.accountCard}>
          <Text style={styles.cardLabel}>SIGNED IN AS</Text>
          <Text style={styles.name}>
            {currentUser ? `${currentUser.firstname} ${currentUser.surname}` : ""}
          </Text>
          <Text style={styles.email}>{currentUser?.email ?? ""}</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={() => openDialog("email")}
          style={styles.actionButton}
        >
          <View style={styles.actionIcon}>
            <Ionicons name="mail-outline" size={20} color="#ED1C24" />
          </View>
          <View style={styles.actionCopy}>
            <Text style={styles.actionTitle}>Change email</Text>
            <Text style={styles.actionDescription}>
              Update the email address linked to your account.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#777777" />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => openDialog("password")}
          style={styles.actionButton}
        >
          <View style={styles.actionIcon}>
            <Ionicons name="lock-closed-outline" size={20} color="#ED1C24" />
          </View>
          <View style={styles.actionCopy}>
            <Text style={styles.actionTitle}>Change password</Text>
            <Text style={styles.actionDescription}>
              Verify your current password before choosing a new one.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#777777" />
        </Pressable>

        {!!message && <Text style={styles.successMessage}>{message}</Text>}
      </ScrollView>

      <Modal
        animationType="fade"
        transparent
        visible={dialog !== null}
        onRequestClose={closeDialog}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeading}>
                <Text style={styles.modalKicker}>ACCOUNT SETTINGS</Text>
                <Text style={styles.modalTitle}>
                  {dialog === "email" ? "Change email" : "Change password"}
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Close settings dialog"
                accessibilityRole="button"
                disabled={saving}
                onPress={closeDialog}
              >
                <Ionicons name="close" size={22} color="#555555" />
              </Pressable>
            </View>

            <KeyboardAwareScrollView
              bottomOffset={45}
              keyboardShouldPersistTaps="handled"
              style={styles.modalFormScroll}
            >
              {dialog === "email" ? (
                <>
                  <Text style={styles.inputLabel}>NEW EMAIL</Text>
                  <TextInput
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    onChangeText={setEmail}
                    placeholder="name@example.com"
                    placeholderTextColor="#999999"
                    style={styles.input}
                    value={email}
                  />
                </>
              ) : (
                <>
                  <TextInput
                    autoComplete="current-password"
                    onChangeText={setCurrentPassword}
                    placeholder="Current password"
                    placeholderTextColor="#999999"
                    secureTextEntry
                    style={styles.input}
                    value={currentPassword}
                  />
                  <TextInput
                    autoComplete="new-password"
                    onChangeText={setNewPassword}
                    placeholder="New password"
                    placeholderTextColor="#999999"
                    secureTextEntry
                    style={styles.input}
                    value={newPassword}
                  />
                  <TextInput
                    autoComplete="new-password"
                    onChangeText={setRepeatedPassword}
                    placeholder="Repeat new password"
                    placeholderTextColor="#999999"
                    secureTextEntry
                    style={styles.input}
                    value={repeatedPassword}
                  />
                </>
              )}

              {!!formError && (
                <Text style={styles.errorMessage}>{formError}</Text>
              )}
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() =>
                  void (dialog === "email" ? saveEmail() : savePassword())
                }
                style={[styles.saveButton, saving && styles.disabledButton]}
              >
                <Text style={styles.saveText}>
                  {saving
                    ? "SAVING..."
                    : dialog === "email"
                      ? "SAVE EMAIL"
                      : "SAVE PASSWORD"}
                </Text>
                <Ionicons
                  name={dialog === "email" ? "arrow-forward" : "checkmark"}
                  size={18}
                  color="#FFFFFF"
                />
              </Pressable>
            </KeyboardAwareScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: "#F5F5F5", flex: 1 },
  content: {
    flexGrow: 1,
    paddingBottom: 40,
    paddingHorizontal: 22,
    paddingTop: 28,
  },
  kicker: {
    color: "#ED1C24",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  heading: {
    color: "#111111",
    fontSize: 30,
    fontWeight: "800",
    marginTop: 8,
  },
  intro: {
    color: "#666666",
    fontSize: 14,
    lineHeight: 21,
    marginTop: 6,
  },
  accountCard: {
    backgroundColor: "#FFFFFF",
    borderColor: "#E5E5E5",
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 28,
    padding: 18,
  },
  cardLabel: {
    color: "#777777",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1,
  },
  name: { color: "#111111", fontSize: 17, fontWeight: "700", marginTop: 11 },
  email: { color: "#666666", fontSize: 13, marginTop: 4 },
  actionButton: {
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderColor: "#E5E5E5",
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: 13,
    marginTop: 12,
    minHeight: 82,
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  actionIcon: {
    alignItems: "center",
    backgroundColor: "#FFF0F0",
    borderRadius: 21,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  actionCopy: { flex: 1 },
  actionTitle: { color: "#111111", fontSize: 14, fontWeight: "700" },
  actionDescription: {
    color: "#777777",
    fontSize: 11,
    lineHeight: 16,
    marginTop: 4,
  },
  successMessage: { color: "#237346", fontSize: 13, marginTop: 18 },
  modalBackdrop: {
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
    flex: 1,
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    maxHeight: "90%",
    maxWidth: 480,
    padding: 22,
    width: "100%",
  },
  modalFormScroll: { maxHeight: 480 },
  modalHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 19,
  },
  modalHeading: { flex: 1 },
  modalKicker: {
    color: "#777777",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
    marginBottom: 6,
  },
  modalTitle: { color: "#111111", fontSize: 21, fontWeight: "800" },
  inputLabel: {
    color: "#777777",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1,
    marginBottom: 7,
  },
  input: {
    backgroundColor: "#FFFFFF",
    borderColor: "#DADADA",
    borderRadius: 9,
    borderWidth: 1,
    color: "#111111",
    fontSize: 15,
    height: 50,
    marginBottom: 12,
    paddingHorizontal: 13,
  },
  errorMessage: { color: "#B3261E", fontSize: 12, marginBottom: 4 },
  saveButton: {
    alignItems: "center",
    backgroundColor: "#ED1C24",
    borderRadius: 999,
    flexDirection: "row",
    height: 48,
    justifyContent: "space-between",
    marginTop: 7,
    paddingHorizontal: 17,
  },
  saveText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1,
  },
  disabledButton: { opacity: 0.6 },
});
