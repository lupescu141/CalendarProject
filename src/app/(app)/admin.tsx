import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { AssignmentAttachments } from "../../components/assignment-attachments";
import { SignOutPrompt } from "../../components/sign-out-prompt";
import { useSession } from "../../ctx";
import {
  acknowledgeAssignmentNotification,
  createAssignment,
  createBroadcastAssignment,
  createManagedUser,
  listAssignments,
  listUsers,
  notifyAssignment,
  updateAssignmentDetails,
  updateAssignmentFeedback,
  updateAssignmentStatus,
  updateManagedUser,
  updateUserAdminStatus,
  type AccountProfileInput,
  type AssignmentRecord,
  type NewAccountInput,
  type UserRecord,
} from "../../lib/adminApi";
import { mergeStyleSheets } from "../../lib/mergeStyleSheets";
const today = new Date();
const defaultDueDate = new Date(
  today.getFullYear(),
  today.getMonth(),
  today.getDate() + 7,
)
  .toISOString()
  .slice(0, 10);
const statusLabels = ["TO DO", "IN PROGRESS", "OVERDUE", "DONE"] as const;
const statuses = [0, 1, 2, 3] as const;
const statusColors = ["#E8E8E8", "#777777", "#ED1C24", "#3D8B5C"];
const statusTextColors = ["#333333", "#FFFFFF", "#FFFFFF", "#FFFFFF"];

type FeedbackMessage = { speaker: string; text: string };
type AccountPanel = "list" | "actions" | "edit" | "create" | "confirm-admin";
type AccountDraft = {
  firstname: string;
  surname: string;
  username: string;
  email: string;
  facility: string;
  password: string;
  repeatedPassword: string;
  admin: boolean;
};

const emptyAccountDraft: AccountDraft = {
  firstname: "",
  surname: "",
  username: "",
  email: "",
  facility: "",
  password: "",
  repeatedPassword: "",
  admin: false,
};

const notificationWaiting = "Notification waiting for response";
const notificationReceived = "Notification received";

function parseFeedback(feedback: string | null): FeedbackMessage[] {
  if (!feedback) return [];

  const messages: FeedbackMessage[] = [];
  const messagePattern = /<#([^>]+)#>([\s\S]*?)(?:<\(#\1#\)>|<#\1#>)/gi;
  let match: RegExpExecArray | null;
  while ((match = messagePattern.exec(feedback)) !== null) {
    if (match[2].trim())
      messages.push({ speaker: match[1], text: match[2].trim() });
  }

  return messages.length
    ? messages
    : [{ speaker: "FEEDBACK", text: feedback.trim() }];
}

function formatCreatedDate(value: string) {
  const date = new Date(value.replace(" ", "T"));
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-US", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
}

export default function Admin() {
  const router = useRouter();
  const { currentUser, signOut, updateCurrentUser } = useSession();
  const { width: windowWidth } = useWindowDimensions();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [selectedUser, setSelectedUser] = useState<UserRecord | null>(null);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [accountPanel, setAccountPanel] = useState<AccountPanel | null>(null);
  const [accountTarget, setAccountTarget] = useState<UserRecord | null>(null);
  const [accountSearch, setAccountSearch] = useState("");
  const [accountDraft, setAccountDraft] =
    useState<AccountDraft>(emptyAccountDraft);
  const [accountAuthorizationPassword, setAccountAuthorizationPassword] =
    useState("");
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountError, setAccountError] = useState("");
  const [accountNotice, setAccountNotice] = useState("");
  const [assignmentName, setAssignmentName] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState(defaultDueDate);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [expandedUser, setExpandedUser] = useState<UserRecord | null>(null);
  const [assignments, setAssignments] = useState<AssignmentRecord[]>([]);
  const [assignmentsLoading, setAssignmentsLoading] = useState(false);
  const [selectedAssignment, setSelectedAssignment] =
    useState<AssignmentRecord | null>(null);
  const [feedbackDraft, setFeedbackDraft] = useState("");
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState(false);
  const [assignmentDescriptionDraft, setAssignmentDescriptionDraft] =
    useState("");
  const [assignmentDueDateDraft, setAssignmentDueDateDraft] = useState("");
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const [notificationSaving, setNotificationSaving] = useState(false);
  const [signOutPromptOpen, setSignOutPromptOpen] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [assignmentSort, setAssignmentSort] = useState<
    "due" | "name" | "status"
  >("due");
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [directoryLayout, setDirectoryLayout] = useState<"table" | "grid">(
    "table",
  );
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [timelineMonthWidth, setTimelineMonthWidth] = useState(0);
  const [timelineViewportWidth, setTimelineViewportWidth] = useState(0);
  const timelineScrollRef = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    let mounted = true;
    listUsers()
      .then((records) => {
        if (mounted) setUsers(records);
      })
      .catch(() => {
        if (mounted) {
          setLoadError(true);
          setMessage(
            "Could not connect to the admin API. Start it with npm run api.",
          );
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (currentUser?.admin) return;
    router.replace("/(app)/calendar");
  }, [currentUser, router]);

  useEffect(() => {
    const interval = setInterval(() => setCurrentDate(new Date()), 60_000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!expandedUser) return;

    let active = true;
    let refreshing = false;
    const refreshAssignments = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const records = await listAssignments(expandedUser.facility);
        if (!active) return;
        setAssignments(records);
        setSelectedAssignment((current) =>
          current
            ? (records.find((assignment) => assignment.id === current.id) ??
              null)
            : null,
        );
      } catch (error) {
        if (active)
          setMessage(
            `Could not load assignments: ${error instanceof Error ? error.message : "check the admin API"}`,
          );
      } finally {
        refreshing = false;
        if (active) setAssignmentsLoading(false);
      }
    };

    void refreshAssignments();
    const interval = setInterval(() => void refreshAssignments(), 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [expandedUser, router]);

  function openAssignment(user: UserRecord) {
    setBroadcastOpen(false);
    setSelectedUser(user);
    setAssignmentName("");
    setDescription("");
    setDueDate(defaultDueDate);
    setMessage("");
  }

  function openBroadcastAssignment() {
    setSelectedUser(null);
    setAssignmentName("");
    setDescription("");
    setDueDate(defaultDueDate);
    setMessage("");
    setBroadcastOpen(true);
  }

  function closeAssignmentForm() {
    setSelectedUser(null);
    setBroadcastOpen(false);
  }

  function openManageAccounts() {
    setAccountPanel("list");
    setAccountTarget(null);
    setAccountSearch("");
    setAccountAuthorizationPassword("");
    setAccountError("");
    setAccountNotice("");
  }

  function closeManageAccounts() {
    if (accountSaving) return;
    setAccountPanel(null);
    setAccountTarget(null);
    setAccountAuthorizationPassword("");
    setAccountError("");
  }

  function openAccountActions(user: UserRecord) {
    setAccountTarget(user);
    setAccountAuthorizationPassword("");
    setAccountError("");
    setAccountPanel("actions");
  }

  function editAccount() {
    if (!accountTarget) return;
    setAccountDraft({
      firstname: accountTarget.firstname,
      surname: accountTarget.surname,
      username: accountTarget.username,
      email: accountTarget.email,
      facility: accountTarget.facility,
      password: "",
      repeatedPassword: "",
      admin: accountTarget.admin,
    });
    setAccountAuthorizationPassword("");
    setAccountError("");
    setAccountPanel("edit");
  }

  function createAccount() {
    setAccountTarget(null);
    setAccountDraft(emptyAccountDraft);
    setAccountAuthorizationPassword("");
    setAccountError("");
    setAccountPanel("create");
  }

  function updateAccountDraft<Key extends keyof AccountDraft>(
    key: Key,
    value: AccountDraft[Key],
  ) {
    setAccountDraft((draft) => ({ ...draft, [key]: value }));
  }

  function goBackToAccountList() {
    if (accountPanel === "confirm-admin") {
      setAccountPanel("actions");
    } else {
      setAccountPanel("list");
      setAccountTarget(null);
    }
    setAccountAuthorizationPassword("");
    setAccountError("");
  }

  function replaceManagedUser(updatedUser: UserRecord) {
    setUsers((current) =>
      current.map((user) => (user.id === updatedUser.id ? updatedUser : user)),
    );
    setExpandedUser((current) =>
      current?.id === updatedUser.id ? updatedUser : current,
    );
    if (currentUser?.id === updatedUser.id) updateCurrentUser(updatedUser);
  }

  async function saveManagedAccount() {
    if (!currentUser) return;
    const firstname = accountDraft.firstname.trim();
    const surname = accountDraft.surname.trim();
    const username = accountDraft.username.trim();
    const email = accountDraft.email.trim();
    const facility = accountDraft.facility.trim();
    const isCreating = accountPanel === "create";

    if (!firstname || !surname || !username || !email || !facility) {
      setAccountError("Complete all required account fields.");
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setAccountError("Enter a valid email address.");
      return;
    }
    if (isCreating && !accountDraft.password) {
      setAccountError("A password is required for a new account.");
      return;
    }
    if (!accountAuthorizationPassword) {
      setAccountError("Enter your admin password to confirm this change.");
      return;
    }
    if (
      accountDraft.password &&
      accountDraft.password !== accountDraft.repeatedPassword
    ) {
      setAccountError("The passwords do not match.");
      return;
    }

    const profile: AccountProfileInput = {
      firstname,
      surname,
      username,
      email,
      facility,
      ...(accountDraft.password ? { password: accountDraft.password } : {}),
    };

    setAccountSaving(true);
    setAccountError("");
    try {
      let updatedUser: UserRecord;
      if (isCreating) {
        const newAccount: NewAccountInput = {
          firstname,
          surname,
          username,
          email,
          facility,
          password: accountDraft.password,
          admin: accountDraft.admin,
        };
        updatedUser = await createManagedUser(
          currentUser.id,
          accountAuthorizationPassword,
          newAccount,
        );
        setUsers((current) => [updatedUser, ...current]);
        setAccountNotice("Account created.");
      } else if (accountPanel === "edit" && accountTarget) {
        updatedUser = await updateManagedUser(
          accountTarget.id,
          currentUser.id,
          accountAuthorizationPassword,
          profile,
        );
        replaceManagedUser(updatedUser);
        setAccountNotice("Account updated.");
      } else {
        return;
      }

      setAccountTarget(null);
      setAccountAuthorizationPassword("");
      setAccountPanel("list");
    } catch (error) {
      setAccountError(
        error instanceof Error ? error.message : "Account could not be saved.",
      );
    } finally {
      setAccountSaving(false);
    }
  }

  async function confirmAdminPrivilegeChange() {
    if (!currentUser || !accountTarget) return;
    if (accountTarget.id === currentUser.id && accountTarget.admin) {
      setAccountError("You cannot remove your own admin privileges.");
      return;
    }
    if (!accountAuthorizationPassword) {
      setAccountError("Enter your admin password to confirm this change.");
      return;
    }

    setAccountSaving(true);
    setAccountError("");
    try {
      const updatedUser = await updateUserAdminStatus(
        accountTarget.id,
        currentUser.id,
        accountAuthorizationPassword,
        !accountTarget.admin,
      );
      replaceManagedUser(updatedUser);
      setAccountNotice(
        `${updatedUser.firstname} ${updatedUser.surname} ${
          updatedUser.admin ? "now has" : "no longer has"
        } admin privileges.`,
      );
      setAccountTarget(null);
      setAccountAuthorizationPassword("");
      setAccountPanel("list");
    } catch (error) {
      setAccountError(
        error instanceof Error
          ? error.message
          : "Admin privileges could not be updated.",
      );
    } finally {
      setAccountSaving(false);
    }
  }

  async function toggleUserAssignments(user: UserRecord) {
    if (expandedUser?.id === user.id) {
      setExpandedUser(null);
      return;
    }

    setExpandedUser(user);
    setAssignments([]);
    setAssignmentsLoading(true);
  }

  async function changeStatus(
    assignment: AssignmentRecord,
    status: 0 | 1 | 2 | 3,
  ) {
    setMessage("");
    try {
      const updated = await updateAssignmentStatus(assignment.id, status);
      setAssignments((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (error) {
      setMessage(
        `Status update failed: ${error instanceof Error ? error.message : "check the admin API"}`,
      );
    }
  }

  function openAssignmentDetails(assignment: AssignmentRecord) {
    setSelectedAssignment(assignment);
    setFeedbackDraft("");
    setEditingAssignment(false);
    setAssignmentDescriptionDraft(assignment.description);
    setAssignmentDueDateDraft(assignment.end_date.slice(0, 10));
    setMessage("");
    if (assignment.important === 2) {
      acknowledgeAssignmentNotification(assignment.id)
        .then((updated) => {
          setAssignments((current) =>
            current.map((item) => (item.id === updated.id ? updated : item)),
          );
          setSelectedAssignment(updated);
        })
        .catch(() => setMessage("Notification could not be acknowledged."));
    }
  }

  async function saveAssignmentDetails() {
    if (
      !selectedAssignment ||
      !assignmentDescriptionDraft.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(assignmentDueDateDraft)
    ) {
      setMessage("Add a description and valid due date.");
      return;
    }
    setAssignmentSaving(true);
    setMessage("");
    try {
      const updated = await updateAssignmentDetails(
        selectedAssignment.id,
        assignmentDescriptionDraft.trim(),
        `${assignmentDueDateDraft} 23:59:59`,
      );
      setAssignments((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setSelectedAssignment(updated);
      setEditingAssignment(false);
    } catch {
      setMessage(
        "Assignment could not be updated. Check the database connection.",
      );
    } finally {
      setAssignmentSaving(false);
    }
  }

  async function sendNotification() {
    if (!selectedAssignment || selectedAssignment.important === 1) return;
    setNotificationSaving(true);
    setMessage("");
    try {
      const updated = await notifyAssignment(selectedAssignment.id);
      setAssignments((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setSelectedAssignment(updated);
    } catch {
      setMessage(
        "Notification could not be sent. Check the database connection.",
      );
    } finally {
      setNotificationSaving(false);
    }
  }

  async function saveFeedback() {
    if (!selectedAssignment || !feedbackDraft.trim()) return;

    setFeedbackSaving(true);
    setMessage("");
    const nextFeedback = `${selectedAssignment.feedback ? `${selectedAssignment.feedback.trim()}\n` : ""}<#ADMIN#>${feedbackDraft.trim()}<(#ADMIN#)>`;
    try {
      const updated = await updateAssignmentFeedback(
        selectedAssignment.id,
        nextFeedback,
      );
      setAssignments((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setSelectedAssignment(updated);
      setFeedbackDraft("");
    } catch {
      setMessage("Feedback could not be saved. Check the database connection.");
    } finally {
      setFeedbackSaving(false);
    }
  }

  async function saveAssignment() {
    if (
      (!selectedUser && !broadcastOpen) ||
      !assignmentName.trim() ||
      !description.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)
    ) {
      setMessage("Add a name, description, and valid due date.");
      return;
    }

    setSaving(true);
    setMessage("");
    try {
      if (broadcastOpen) {
        const result = await createBroadcastAssignment({
          description: description.trim(),
          end_date: `${dueDate} 23:59:59`,
          name: assignmentName.trim(),
        });
        closeAssignmentForm();
        setMessage(`Assignment broadcast to ${result.count} users.`);
      } else if (selectedUser) {
        await createAssignment({
          assigned_to_user_id: selectedUser.id,
          description: description.trim(),
          end_date: `${dueDate} 23:59:59`,
          facility: selectedUser.facility,
          name: assignmentName.trim(),
        });
        const recipient = selectedUser.firstname;
        closeAssignmentForm();
        setMessage(`Assignment sent to ${recipient}.`);
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Assignment could not be sent. Check the database connection.",
      );
    } finally {
      setSaving(false);
    }
  }

  const facilities = new Set(users.map((user) => user.facility)).size;
  const filteredManagedUsers = users
    .filter((user) =>
      `${user.firstname} ${user.surname} ${user.username} ${user.email} ${user.facility}`
        .toLowerCase()
        .includes(accountSearch.trim().toLowerCase()),
    )
    .sort((left, right) =>
      `${left.firstname} ${left.surname}`.localeCompare(
        `${right.firstname} ${right.surname}`,
      ),
    );
  const filteredUsers = users
    .filter((user) =>
      `${user.firstname} ${user.surname} ${user.email} ${user.facility}`
        .toLowerCase()
        .includes(userSearch.trim().toLowerCase()),
    )
    .sort((left, right) =>
      `${left.facility} ${left.firstname} ${left.surname}`.localeCompare(
        `${right.facility} ${right.firstname} ${right.surname}`,
      ),
    );
  const visibleAssignments = assignments
    .filter((assignment) => !attentionOnly || assignment.status === 2)
    .sort((left, right) => {
      if (assignmentSort === "name") return left.name.localeCompare(right.name);
      if (assignmentSort === "status")
        return (
          left.status - right.status ||
          left.end_date.localeCompare(right.end_date)
        );
      return left.end_date.localeCompare(right.end_date);
    });
  const openAssignmentCount = assignments.filter(
    (assignment) => assignment.status !== 3,
  ).length;
  const overdueAssignmentCount = assignments.filter(
    (assignment) => assignment.status === 2,
  ).length;
  const timelineYear = currentDate.getFullYear();
  const todayMonth = currentDate.getMonth();
  const todayDay = currentDate.getDate();
  const isCompactTimeline = windowWidth < 600;
  const timelineTaskWidth = isCompactTimeline ? 130 : 190;
  const timelineMinWidth = isCompactTimeline ? 720 : 860;
  const todayMonthProgress =
    todayMonth +
    (todayDay - 0.5) / new Date(timelineYear, todayMonth + 1, 0).getDate();
  const timelineMonths = Array.from({ length: 12 }, (_, index) =>
    new Date(timelineYear, index, 1)
      .toLocaleDateString("en-US", { month: "short" })
      .toUpperCase(),
  );

  useEffect(() => {
    if (
      directoryLayout !== "grid" ||
      timelineMonthWidth === 0 ||
      timelineViewportWidth === 0
    ) {
      return;
    }

    timelineScrollRef.current?.scrollTo({
      x: Math.max(
        0,
        timelineTaskWidth +
          (timelineMonthWidth * todayMonthProgress) / 12 -
          timelineViewportWidth / 2,
      ),
      animated: false,
    });
  }, [
    directoryLayout,
    todayDay,
    todayMonth,
    timelineMonthWidth,
    timelineTaskWidth,
    timelineViewportWidth,
    timelineYear,
    todayMonthProgress,
  ]);

  return currentUser?.admin ? (
    <KeyboardAwareScrollView
      bottomOffset={75}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View style={styles.brandGroup}>
          <Text style={styles.brandName}>
            <Text style={styles.brandFirst}>First Stop</Text>
            <Text style={styles.brandStop}> Chain Ops</Text>
          </Text>
          <View style={styles.adminMark}>
            <Ionicons
              name="shield-checkmark-outline"
              size={16}
              color="#ED1C24"
            />
            <Text style={styles.adminMarkText}>HQ DESKTOP</Text>
          </View>
        </View>
        <Pressable
          accessibilityLabel="Sign out"
          accessibilityRole="button"
          onPress={() => setSignOutPromptOpen(true)}
          style={styles.signOutButton}
        >
          <Ionicons name="log-out-outline" size={17} color="#555555" />
          <Text style={styles.signOutText}>SIGN OUT</Text>
        </Pressable>
      </View>

      <View style={styles.pageIntro}>
        <View>
          <Text style={styles.kicker}>CHAIN OPERATIONS · HEADQUARTERS</Text>
          <Text style={styles.heading}>Operations overview</Text>
          <Text style={styles.intro}>
            Manage dealership work, track progress, and keep every team moving.
          </Text>
        </View>
        <View style={styles.introActions}>
          <Pressable
            accessibilityLabel="Manage accounts"
            accessibilityRole="button"
            onPress={openManageAccounts}
            style={styles.manageAccountsButton}
          >
            <Ionicons name="people-outline" size={16} color="#FFFFFF" />
            <Text style={styles.manageAccountsButtonText}>MANAGE ACCOUNTS</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Broadcast assignment to all users"
            accessibilityRole="button"
            onPress={openBroadcastAssignment}
            style={styles.broadcastButton}
          >
            <Ionicons name="megaphone-outline" size={16} color="#FFFFFF" />
            <Text style={styles.broadcastButtonText}>BROADCAST</Text>
          </Pressable>
          <View style={styles.liveBadge}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>LIVE OVERVIEW</Text>
          </View>
        </View>
      </View>

      <View style={styles.kpiGrid}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>TEAM MEMBERS</Text>
          <Text style={styles.kpiValue}>{users.length}</Text>
          <Text style={styles.kpiSub}>across the chain</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>DEALERSHIPS</Text>
          <Text style={styles.kpiValue}>{facilities}</Text>
          <Text style={styles.kpiSub}>represented locations</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>OPEN ASSIGNMENTS</Text>
          <Text style={styles.kpiValue}>
            {expandedUser ? openAssignmentCount : "—"}
          </Text>
          <Text style={styles.kpiSub}>
            {expandedUser ? expandedUser.facility : "select a dealership"}
          </Text>
        </View>
        <View style={[styles.kpiCard, styles.attentionKpi]}>
          <Text style={styles.kpiLabel}>NEEDS ATTENTION</Text>
          <Text style={styles.kpiValue}>
            {expandedUser ? overdueAssignmentCount : "—"}
          </Text>
          <Text style={styles.kpiSub}>
            {expandedUser ? "overdue assignments" : "select a dealership"}
          </Text>
        </View>
      </View>

      <View style={styles.sectionHeader}>
        <View>
          <Text style={styles.sectionTitle}>DEALERSHIP DIRECTORY</Text>
          <Text style={styles.sectionSub}>
            Select a team member to review their location’s assignments.
          </Text>
        </View>
        <Text style={styles.count}>
          {users.length} USERS · {facilities} LOCATIONS
        </Text>
      </View>
      <View style={styles.toolbar}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color="#8A8A8A" />
          <TextInput
            accessibilityLabel="Search team members and dealerships"
            onChangeText={setUserSearch}
            placeholder="Search people or dealerships"
            placeholderTextColor="#777777"
            style={styles.searchInput}
            value={userSearch}
          />
        </View>
        <View style={styles.layoutToggle}>
          <Text style={styles.sortHint}>LAYOUT</Text>
          {(["table", "grid"] as const).map((layout) => (
            <Pressable
              accessibilityRole="button"
              key={layout}
              onPress={() => setDirectoryLayout(layout)}
              style={[
                styles.layoutButton,
                directoryLayout === layout && styles.layoutButtonActive,
              ]}
            >
              <Text
                style={[
                  styles.layoutButtonText,
                  directoryLayout === layout && styles.layoutButtonTextActive,
                ]}
              >
                {layout === "table" ? "A · TABLE" : "B · GRID"}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      {loading && <Text style={styles.emptyText}>Loading users...</Text>}
      {!loading && !loadError && users.length === 0 && (
        <Text style={styles.emptyText}>No users found.</Text>
      )}
      {!loading && users.length > 0 && filteredUsers.length === 0 && (
        <Text style={styles.emptyText}>No team members match that search.</Text>
      )}
      <View
        style={[styles.userList, directoryLayout === "grid" && styles.userGrid]}
      >
        {filteredUsers.map((user) => (
          <View
            key={user.id}
            style={directoryLayout === "grid" ? styles.userGridItem : undefined}
          >
            <View
              style={[
                styles.userRow,
                expandedUser?.id === user.id && styles.selectedUserRow,
              ]}
            >
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {user.firstname.charAt(0)}
                  {user.surname.charAt(0)}
                </Text>
              </View>
              <Pressable
                accessibilityLabel={`Show assignments for ${user.firstname} ${user.surname}`}
                accessibilityRole="button"
                onPress={() => toggleUserAssignments(user)}
                style={styles.userDetails}
              >
                <Text style={styles.userName}>{user.facility}</Text>
                <Text style={styles.userMeta}>
                  {user.firstname} {user.surname} · {user.email}
                  {Boolean(user.admin) ? (
                    <Text style={styles.adminBadge}> ADMIN</Text>
                  ) : null}
                </Text>
              </Pressable>
              <Pressable
                accessibilityLabel={`Review assignments for ${user.firstname} ${user.surname}`}
                accessibilityRole="button"
                onPress={() => void toggleUserAssignments(user)}
                style={styles.reviewButton}
              >
                <Text style={styles.reviewText}>
                  {expandedUser?.id === user.id ? "CLOSE" : "OPEN"}
                </Text>
                <Ionicons
                  name={
                    expandedUser?.id === user.id
                      ? "chevron-up"
                      : "chevron-forward"
                  }
                  size={16}
                  color="#555555"
                />
              </Pressable>
              <Pressable
                accessibilityLabel={`Assign work to ${user.firstname} ${user.surname}`}
                accessibilityRole="button"
                onPress={() => openAssignment(user)}
                style={styles.assignButton}
              >
                <Ionicons name="add" size={18} color="#FFFFFF" />
                <Text style={styles.assignText}>ASSIGN</Text>
              </Pressable>
            </View>
            {expandedUser?.id === user.id && (
              <View style={styles.assignmentPanel}>
                <View style={styles.assignmentPanelHeader}>
                  <View>
                    <Text style={styles.assignmentPanelTitle}>
                      ASSIGNMENTS · {user.facility}
                    </Text>
                    <Text style={styles.assignmentPanelSub}>
                      {assignments.length} total · {openAssignmentCount} open ·{" "}
                      {overdueAssignmentCount} overdue
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setAttentionOnly((value) => !value)}
                    style={[
                      styles.filterButton,
                      attentionOnly && styles.filterButtonActive,
                    ]}
                  >
                    <Ionicons
                      name="alert-circle-outline"
                      size={15}
                      color={attentionOnly ? "#FFFFFF" : "#777777"}
                    />
                    <Text
                      style={[
                        styles.filterText,
                        attentionOnly && styles.filterTextActive,
                      ]}
                    >
                      {attentionOnly ? "ALL TASKS" : "NEEDS ATTENTION"}
                    </Text>
                  </Pressable>
                </View>
                <View style={styles.assignmentToolbar}>
                  <Text style={styles.assignmentToolbarLabel}>SORT TASKS</Text>
                  {(["due", "name", "status"] as const).map((sort) => (
                    <Pressable
                      accessibilityRole="button"
                      key={sort}
                      onPress={() => setAssignmentSort(sort)}
                      style={[
                        styles.sortButton,
                        assignmentSort === sort && styles.sortButtonActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.sortButtonText,
                          assignmentSort === sort &&
                            styles.sortButtonTextActive,
                        ]}
                      >
                        {sort === "due"
                          ? "DUE DATE"
                          : sort === "name"
                            ? "NAME"
                            : "STATUS"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {assignmentsLoading && (
                  <Text style={styles.assignmentEmpty}>
                    Loading assignments...
                  </Text>
                )}
                {!assignmentsLoading && assignments.length === 0 && (
                  <Text style={styles.assignmentEmpty}>
                    No assignments for this facility yet. Assign the first task
                    to get started.
                  </Text>
                )}
                {!assignmentsLoading &&
                  assignments.length > 0 &&
                  visibleAssignments.length === 0 && (
                    <Text style={styles.assignmentEmpty}>
                      No overdue assignments for this location.
                    </Text>
                  )}
                {!assignmentsLoading &&
                  directoryLayout === "grid" &&
                  visibleAssignments.length > 0 && (
                    <View style={styles.timelineCard}>
                      <View style={styles.timelineHeading}>
                        <View>
                          <Text style={styles.timelineTitle}>
                            ASSIGNMENT TIMELINE
                          </Text>
                          <Text style={styles.timelineSubtitle}>
                            Due dates and progress · {timelineYear}
                          </Text>
                        </View>
                        <View style={styles.timelineLegend}>
                          {statuses.map((status) => (
                            <View key={status} style={styles.legendItem}>
                              <View
                                style={[
                                  styles.legendDot,
                                  { backgroundColor: statusColors[status] },
                                ]}
                              />
                              <Text style={styles.legendLabel}>
                                {statusLabels[status]}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                      <ScrollView
                        horizontal
                        onLayout={({ nativeEvent }) =>
                          setTimelineViewportWidth(nativeEvent.layout.width)
                        }
                        ref={timelineScrollRef}
                        showsHorizontalScrollIndicator
                      >
                        <View
                          style={[
                            styles.timeline,
                            { minWidth: timelineMinWidth },
                          ]}
                        >
                          <View style={styles.timelineHeaderRow}>
                            <Text
                              style={[
                                styles.timelineTaskHeader,
                                { width: timelineTaskWidth },
                              ]}
                            >
                              ASSIGNMENT
                            </Text>
                            <View
                              onLayout={({ nativeEvent }) =>
                                setTimelineMonthWidth(
                                  nativeEvent.layout.width,
                                )
                              }
                              style={styles.timelineMonthHeader}
                            >
                              {timelineMonths.map((month, index) => (
                                <Text
                                  key={`${month}-${index}`}
                                  style={styles.timelineMonth}
                                >
                                  {month}
                                </Text>
                              ))}
                            </View>
                          </View>
                          {visibleAssignments.map((assignment) => {
                            const dueDate = new Date(
                              `${assignment.end_date.slice(0, 10)}T12:00:00`,
                            );
                            const createdDate = new Date(
                              assignment.date_created.replace(" ", "T"),
                            );
                            const dueMonth =
                              dueDate.getFullYear() === timelineYear
                                ? dueDate.getMonth()
                                : -1;
                            const startMonth =
                              Number.isNaN(createdDate.getTime()) ||
                              createdDate.getFullYear() < timelineYear
                                ? 0
                                : createdDate.getFullYear() > timelineYear
                                  ? dueMonth
                                  : createdDate.getMonth();
                            const rangeStart =
                              dueMonth < 0
                                ? -1
                                : Math.min(startMonth, dueMonth);
                            return (
                              <View
                                key={assignment.id}
                                style={styles.timelineRow}
                              >
                                <Pressable
                                  accessibilityLabel={`Open assignment ${assignment.name}`}
                                  accessibilityRole="button"
                                  onPress={() =>
                                    openAssignmentDetails(assignment)
                                  }
                                  style={[
                                    styles.timelineTask,
                                    { width: timelineTaskWidth },
                                  ]}
                                >
                                  <Text
                                    numberOfLines={1}
                                    style={styles.timelineTaskName}
                                  >
                                    {assignment.name}
                                  </Text>
                                  <Text style={styles.timelineTaskDue}>
                                    DUE{" "}
                                    {dueDate.toLocaleDateString("en-US", {
                                      month: "short",
                                      day: "numeric",
                                    })}
                                  </Text>
                                </Pressable>
                                <View style={styles.timelineMonths}>
                                  {timelineMonths.map((month, index) => {
                                    const inRange =
                                      rangeStart >= 0 &&
                                      index >= rangeStart &&
                                      index <= dueMonth;
                                    return (
                                      <View
                                        key={`${month}-${index}`}
                                        style={styles.timelineMonthCell}
                                      >
                                        {inRange && (
                                          <Pressable
                                            accessibilityLabel={`${assignment.name}, ${statusLabels[assignment.status]}, ${month}`}
                                            accessibilityRole="button"
                                            onPress={() =>
                                              openAssignmentDetails(assignment)
                                            }
                                            style={[
                                              styles.timelineBar,
                                              {
                                                backgroundColor:
                                                  statusColors[
                                                    assignment.status
                                                  ] ?? statusColors[0],
                                              },
                                              index === rangeStart &&
                                                styles.timelineBarStart,
                                              index === dueMonth &&
                                                styles.timelineBarEnd,
                                            ]}
                                          >
                                            {index === rangeStart && (
                                              <View
                                                style={styles.timelineBarMarker}
                                              />
                                            )}
                                          </Pressable>
                                        )}
                                      </View>
                                    );
                                  })}
                                </View>
                              </View>
                            );
                          })}
                          {timelineMonthWidth > 0 && (
                            <View
                              pointerEvents="none"
                              style={[
                                styles.timelineTodayLine,
                                {
                                  left:
                                    timelineTaskWidth +
                                    (timelineMonthWidth * todayMonthProgress) /
                                      12,
                                },
                              ]}
                            />
                          )}
                        </View>
                      </ScrollView>
                      <Text style={styles.timelineHint}>
                        Select a task or timeline bar to view details and update
                        its status.
                      </Text>
                    </View>
                  )}
                {!assignmentsLoading &&
                  directoryLayout === "table" &&
                  visibleAssignments.map((assignment) => (
                    <View key={assignment.id} style={styles.assignmentRow}>
                      <View style={styles.assignmentTopRow}>
                        <View style={styles.assignmentDetails}>
                          <Text style={styles.assignmentName}>
                            {assignment.name}
                          </Text>
                          <Text style={styles.assignmentDescription}>
                            {assignment.description}
                          </Text>
                          <Text style={styles.assignmentDue}>
                            DUE {assignment.end_date}
                          </Text>
                        </View>
                        <Pressable
                          accessibilityLabel={`Expand ${assignment.name}`}
                          accessibilityRole="button"
                          hitSlop={8}
                          onPress={() => openAssignmentDetails(assignment)}
                          style={styles.expandButton}
                        >
                          <Ionicons
                            name="open-outline"
                            size={18}
                            color="#ED1C24"
                          />
                        </Pressable>
                      </View>
                      <View style={styles.statusOptions}>
                        {statuses.map((status) => (
                          <Pressable
                            accessibilityLabel={`Set ${assignment.name} to ${statusLabels[status]}`}
                            accessibilityRole="button"
                            key={status}
                            onPress={() => changeStatus(assignment, status)}
                            style={[
                              styles.statusButton,
                              { backgroundColor: statusColors[status] },
                              assignment.status === status &&
                                styles.selectedStatus,
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusText,
                                { color: statusTextColors[status] },
                              ]}
                            >
                              {statusLabels[status]}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ))}
              </View>
            )}
          </View>
        ))}
      </View>
      {!!message && <Text style={styles.message}>{message}</Text>}

      <Modal
        animationType="fade"
        transparent
        visible={accountPanel !== null}
        onRequestClose={closeManageAccounts}
      >
        <View style={styles.accountModalBackdrop}>
          <View style={styles.accountModalCard}>
            <View style={styles.accountModalHeader}>
              {accountPanel !== "list" && (
                <Pressable
                  accessibilityLabel="Back to account list"
                  accessibilityRole="button"
                  disabled={accountSaving}
                  onPress={goBackToAccountList}
                  style={styles.accountBackButton}
                >
                  <Ionicons name="arrow-back" size={19} color="#444444" />
                </Pressable>
              )}
              <Text style={styles.accountModalTitle}>
                {accountPanel === "list"
                  ? "Manage Accounts"
                  : accountPanel === "actions"
                    ? "Account Actions"
                    : accountPanel === "edit"
                      ? "Edit Account"
                      : accountPanel === "create"
                        ? "Add New Account"
                        : "Confirm Admin Change"}
              </Text>
              <Pressable
                accessibilityLabel="Close account manager"
                accessibilityRole="button"
                disabled={accountSaving}
                onPress={closeManageAccounts}
              >
                <Ionicons name="close" size={22} color="#555555" />
              </Pressable>
            </View>

            {accountPanel === "list" && (
              <KeyboardAwareScrollView
                bottomOffset={45}
                keyboardShouldPersistTaps="handled"
                style={styles.accountList}
              >
                {!!accountNotice && (
                  <Text style={styles.accountNotice}>{accountNotice}</Text>
                )}
                <View style={styles.accountSearchBox}>
                  <Ionicons name="search-outline" size={17} color="#888888" />
                  <TextInput
                    accessibilityLabel="Search accounts"
                    onChangeText={setAccountSearch}
                    placeholder="Search name, username, email, or facility"
                    placeholderTextColor="#888888"
                    style={styles.accountSearchInput}
                    value={accountSearch}
                  />
                </View>
                {filteredManagedUsers.map((user) => (
                  <View key={user.id} style={styles.accountListRow}>
                    <View style={styles.accountListDetails}>
                      <Text style={styles.accountListName}>
                        {user.firstname} {user.surname}
                      </Text>
                      <Text style={styles.accountListMeta}>
                        {user.email}
                        {Boolean(user.admin) ? (
                          <Text style={styles.adminBadge}> ADMIN</Text>
                        ) : null}
                      </Text>
                      <Text style={styles.accountListSub}>
                        @{user.username} · {user.facility}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityLabel={`Actions for ${user.firstname} ${user.surname}`}
                      accessibilityRole="button"
                      onPress={() => openAccountActions(user)}
                      style={styles.accountMenuButton}
                    >
                      <Ionicons
                        name="ellipsis-vertical"
                        size={18}
                        color="#555555"
                      />
                    </Pressable>
                  </View>
                ))}
                {filteredManagedUsers.length === 0 && (
                  <Text style={styles.accountEmptyText}>
                    {users.length === 0
                      ? "There are no accounts yet."
                      : "No accounts match your search."}
                  </Text>
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={createAccount}
                  style={styles.addAccountButton}
                >
                  <Ionicons name="add" size={19} color="#FFFFFF" />
                  <Text style={styles.addAccountButtonText}>
                    ADD NEW ACCOUNT
                  </Text>
                </Pressable>
              </KeyboardAwareScrollView>
            )}

            {accountPanel === "actions" && accountTarget && (
              <View style={styles.accountActionContent}>
                <Text style={styles.accountActionName}>
                  {accountTarget.firstname} {accountTarget.surname}
                </Text>
                <Text style={styles.accountActionMeta}>
                  {accountTarget.email} · @{accountTarget.username}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={editAccount}
                  style={styles.accountActionButton}
                >
                  <Ionicons name="create-outline" size={18} color="#333333" />
                  <Text style={styles.accountActionButtonText}>
                    EDIT ACCOUNT DETAILS
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{
                    checked: Boolean(accountTarget.admin),
                    disabled:
                      accountTarget.id === currentUser?.id &&
                      Boolean(accountTarget.admin),
                  }}
                  disabled={
                    accountTarget.id === currentUser?.id &&
                    Boolean(accountTarget.admin)
                  }
                  onPress={() => {
                    setAccountError("");
                    setAccountPanel("confirm-admin");
                  }}
                  style={[
                    styles.adminCheckboxRow,
                    accountTarget.id === currentUser?.id &&
                      Boolean(accountTarget.admin) &&
                      styles.accountDisabledAction,
                  ]}
                >
                  <View
                    style={[
                      styles.adminCheckbox,
                      Boolean(accountTarget.admin) &&
                        styles.adminCheckboxSelected,
                    ]}
                  >
                    {Boolean(accountTarget.admin) ? (
                      <Ionicons name="checkmark" size={15} color="#FFFFFF" />
                    ) : null}
                  </View>
                  <View style={styles.adminCheckboxCopy}>
                    <Text style={styles.accountActionButtonText}>
                      Admin privileges
                    </Text>
                    {(
                      accountTarget.id === currentUser?.id &&
                      Boolean(accountTarget.admin)
                    ) ? (
                      <Text style={styles.accountSelfAdminNote}>
                        Your own admin privileges cannot be removed.
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
                {!!accountError && (
                  <Text style={styles.accountError}>{accountError}</Text>
                )}
              </View>
            )}

            {(accountPanel === "edit" || accountPanel === "create") && (
              <KeyboardAwareScrollView
                bottomOffset={55}
                keyboardShouldPersistTaps="handled"
                style={styles.accountFormScroll}
              >
                <Text style={styles.accountFieldLabel}>FIRST NAME *</Text>
                <TextInput
                  onChangeText={(value) =>
                    updateAccountDraft("firstname", value)
                  }
                  placeholder="First name"
                  placeholderTextColor="#888888"
                  style={styles.accountField}
                  value={accountDraft.firstname}
                />
                <Text style={styles.accountFieldLabel}>SURNAME *</Text>
                <TextInput
                  onChangeText={(value) => updateAccountDraft("surname", value)}
                  placeholder="Surname"
                  placeholderTextColor="#888888"
                  style={styles.accountField}
                  value={accountDraft.surname}
                />
                <Text style={styles.accountFieldLabel}>USERNAME *</Text>
                <TextInput
                  autoCapitalize="none"
                  onChangeText={(value) => updateAccountDraft("username", value)}
                  placeholder="Username"
                  placeholderTextColor="#888888"
                  style={styles.accountField}
                  value={accountDraft.username}
                />
                <Text style={styles.accountFieldLabel}>EMAIL *</Text>
                <TextInput
                  autoCapitalize="none"
                  keyboardType="email-address"
                  onChangeText={(value) => updateAccountDraft("email", value)}
                  placeholder="name@example.com"
                  placeholderTextColor="#888888"
                  style={styles.accountField}
                  value={accountDraft.email}
                />
                <Text style={styles.accountFieldLabel}>FACILITY *</Text>
                <TextInput
                  onChangeText={(value) => updateAccountDraft("facility", value)}
                  placeholder="Facility"
                  placeholderTextColor="#888888"
                  style={styles.accountField}
                  value={accountDraft.facility}
                />
                <Text style={styles.accountFieldLabel}>
                  {accountPanel === "create"
                    ? "PASSWORD *"
                    : "NEW PASSWORD (OPTIONAL)"}
                </Text>
                <TextInput
                  autoCapitalize="none"
                  onChangeText={(value) => updateAccountDraft("password", value)}
                  placeholder={
                    accountPanel === "create"
                      ? "Password"
                      : "Leave blank to keep current password"
                  }
                  placeholderTextColor="#888888"
                  secureTextEntry
                  style={styles.accountField}
                  value={accountDraft.password}
                />
                <Text style={styles.accountFieldLabel}>
                  {accountPanel === "create"
                    ? "REPEAT PASSWORD *"
                    : "REPEAT NEW PASSWORD"}
                </Text>
                <TextInput
                  autoCapitalize="none"
                  onChangeText={(value) =>
                    updateAccountDraft("repeatedPassword", value)
                  }
                  placeholder="Repeat password"
                  placeholderTextColor="#888888"
                  secureTextEntry
                  style={styles.accountField}
                  value={accountDraft.repeatedPassword}
                />
                <Text style={styles.accountFieldLabel}>
                  YOUR ADMIN PASSWORD *
                </Text>
                <TextInput
                  autoCapitalize="none"
                  onChangeText={setAccountAuthorizationPassword}
                  placeholder="Confirm your admin password"
                  placeholderTextColor="#888888"
                  secureTextEntry
                  style={styles.accountField}
                  value={accountAuthorizationPassword}
                />
                {accountPanel === "create" && (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: accountDraft.admin }}
                    onPress={() =>
                      updateAccountDraft("admin", !accountDraft.admin)
                    }
                    style={styles.adminCheckboxRow}
                  >
                    <View
                      style={[
                        styles.adminCheckbox,
                        Boolean(accountDraft.admin) &&
                          styles.adminCheckboxSelected,
                      ]}
                    >
                      {Boolean(accountDraft.admin) ? (
                        <Ionicons
                          name="checkmark"
                          size={15}
                          color="#FFFFFF"
                        />
                      ) : null}
                    </View>
                    <Text style={styles.accountActionButtonText}>
                      Admin privileges
                    </Text>
                  </Pressable>
                )}
                {!!accountError && (
                  <Text style={styles.accountError}>{accountError}</Text>
                )}
                <Pressable
                  accessibilityRole="button"
                  disabled={accountSaving}
                  onPress={() => void saveManagedAccount()}
                  style={[
                    styles.accountPrimaryButton,
                    accountSaving && styles.disabledButton,
                  ]}
                >
                  <Text style={styles.accountPrimaryButtonText}>
                    {accountSaving
                      ? "SAVING..."
                      : accountPanel === "create"
                        ? "CREATE ACCOUNT"
                        : "SAVE ACCOUNT"}
                  </Text>
                </Pressable>
              </KeyboardAwareScrollView>
            )}

            {accountPanel === "confirm-admin" && accountTarget && (
              <KeyboardAwareScrollView
                bottomOffset={55}
                contentContainerStyle={styles.accountConfirmContent}
                keyboardShouldPersistTaps="handled"
                style={styles.accountFormScroll}
              >
                <Text style={styles.accountConfirmMessage}>
                  Are you sure you want to{" "}
                  {accountTarget.admin ? "remove" : "give"} admin privileges
                  {accountTarget.admin ? " from " : " to "}
                  {accountTarget.firstname} {accountTarget.surname}?
                </Text>
                <Text style={styles.accountFieldLabel}>
                  YOUR ADMIN PASSWORD *
                </Text>
                <TextInput
                  autoCapitalize="none"
                  onChangeText={setAccountAuthorizationPassword}
                  placeholder="Confirm your admin password"
                  placeholderTextColor="#888888"
                  secureTextEntry
                  style={styles.accountField}
                  value={accountAuthorizationPassword}
                />
                {!!accountError && (
                  <Text style={styles.accountError}>{accountError}</Text>
                )}
                <View style={styles.accountConfirmActions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={accountSaving}
                    onPress={goBackToAccountList}
                    style={styles.accountCancelButton}
                  >
                    <Text style={styles.accountCancelButtonText}>CANCEL</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={accountSaving}
                    onPress={() => void confirmAdminPrivilegeChange()}
                    style={[
                      styles.accountPrimaryButton,
                      accountSaving && styles.disabledButton,
                    ]}
                  >
                    <Text style={styles.accountPrimaryButtonText}>
                      {accountSaving
                        ? "SAVING..."
                        : accountTarget.admin
                          ? "REMOVE ADMIN"
                          : "GRANT ADMIN"}
                    </Text>
                  </Pressable>
                </View>
              </KeyboardAwareScrollView>
            )}
          </View>
        </View>
      </Modal>

      <Modal
        animationType="slide"
        transparent
        visible={selectedUser !== null || broadcastOpen}
        onRequestClose={closeAssignmentForm}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.keyboardModalFrame}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalKicker}>NEW ASSIGNMENT</Text>
                  <Text style={styles.modalTitle}>
                    {broadcastOpen
                      ? "ALL USERS"
                      : `${selectedUser?.firstname} ${selectedUser?.surname}`}
                  </Text>
                </View>
                <Pressable
                  accessibilityLabel="Close assignment form"
                  accessibilityRole="button"
                  onPress={closeAssignmentForm}
                >
                  <Ionicons name="close" size={22} color="#444444" />
                </Pressable>
              </View>
              <KeyboardAwareScrollView
                bottomOffset={0}
                keyboardShouldPersistTaps="handled"
                style={styles.assignmentFormScroll}
              >
                <TextInput
                  onChangeText={setAssignmentName}
                  placeholder="Assignment name"
                  placeholderTextColor="#999999"
                  style={styles.input}
                  value={assignmentName}
                />
                <TextInput
                  multiline
                  onChangeText={setDescription}
                  placeholder="What needs to be done?"
                  placeholderTextColor="#999999"
                  style={[styles.input, styles.descriptionInput]}
                  value={description}
                />
                <Text style={styles.inputLabel}>DUE DATE</Text>
                <TextInput
                  onChangeText={setDueDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor="#999999"
                  style={styles.input}
                  value={dueDate}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={saveAssignment}
                  style={[styles.saveButton, saving && styles.disabledButton]}
                >
                  <Text style={styles.saveText}>
                    {saving
                      ? "SENDING..."
                      : broadcastOpen
                        ? "SEND TO ALL USERS"
                        : "SEND ASSIGNMENT"}
                  </Text>
                  <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
                </Pressable>
              </KeyboardAwareScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        animationType="slide"
        transparent
        visible={selectedAssignment !== null}
        onRequestClose={() => setSelectedAssignment(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.feedbackCard}>
            {selectedAssignment && (
              <>
                <View style={styles.modalHeader}>
                  <View style={styles.feedbackHeading}>
                    <Text style={styles.modalKicker}>ASSIGNMENT DETAILS</Text>
                    <Text style={styles.modalTitle}>
                      {selectedAssignment.name}
                    </Text>
                  </View>
                  <View style={styles.detailHeaderActions}>
                    <Pressable
                      accessibilityLabel="Edit assignment"
                      accessibilityRole="button"
                      onPress={() => setEditingAssignment(true)}
                      style={styles.editButton}
                    >
                      <Ionicons
                        name="create-outline"
                        size={16}
                        color="#444444"
                      />
                      <Text style={styles.editButtonText}>EDIT</Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel="Close assignment details"
                      accessibilityRole="button"
                      onPress={() => setSelectedAssignment(null)}
                    >
                      <Ionicons name="close" size={22} color="#444444" />
                    </Pressable>
                  </View>
                </View>
                <KeyboardAwareScrollView
                  bottomOffset={65}
                  contentContainerStyle={styles.feedbackContent}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                >
                  <Text style={styles.feedbackLabel}>
                    CREATED {formatCreatedDate(selectedAssignment.date_created)}
                  </Text>
                  {editingAssignment ? (
                    <>
                      <TextInput
                        multiline
                        onChangeText={setAssignmentDescriptionDraft}
                        placeholder="What needs to be done?"
                        placeholderTextColor="#999999"
                        style={[styles.input, styles.descriptionInput]}
                        value={assignmentDescriptionDraft}
                      />
                      <Text style={styles.inputLabel}>DUE DATE</Text>
                      <TextInput
                        onChangeText={setAssignmentDueDateDraft}
                        placeholder="YYYY-MM-DD"
                        placeholderTextColor="#999999"
                        style={styles.input}
                        value={assignmentDueDateDraft}
                      />
                      <Pressable
                        accessibilityRole="button"
                        disabled={assignmentSaving}
                        onPress={saveAssignmentDetails}
                        style={[
                          styles.saveButton,
                          assignmentSaving && styles.disabledButton,
                        ]}
                      >
                        <Text style={styles.saveText}>
                          {assignmentSaving ? "SAVING..." : "SAVE CHANGES"}
                        </Text>
                        <Ionicons name="checkmark" size={18} color="#FFFFFF" />
                      </Pressable>
                    </>
                  ) : (
                    <Text style={styles.feedbackDescription}>
                      {selectedAssignment.description}
                    </Text>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Send notification"
                    disabled={
                      notificationSaving || selectedAssignment.important === 1
                    }
                    onPress={sendNotification}
                    style={[
                      styles.notifyButton,
                      (notificationSaving ||
                        selectedAssignment.important === 1) &&
                        styles.disabledButton,
                    ]}
                  >
                    <Ionicons
                      name="notifications-outline"
                      size={17}
                      color="#FFFFFF"
                    />
                    <Text style={styles.saveText}>
                      {selectedAssignment.important === 1
                        ? "NOTIFICATION SENT"
                        : notificationSaving
                          ? "SENDING..."
                          : "NOTIFY"}
                    </Text>
                  </Pressable>
                  <Text style={styles.feedbackSectionTitle}>FEEDBACK</Text>
                  {parseFeedback(selectedAssignment.feedback).map(
                    (entry, index) => {
                      const isNotification =
                        entry.speaker.toUpperCase() === "NOTIFICATION";
                      return (
                        <View
                          key={`${entry.speaker}-${index}`}
                          style={[
                            styles.feedbackMessage,
                            entry.speaker.toUpperCase() === "ADMIN" &&
                              styles.adminMessage,
                            isNotification && styles.notificationMessage,
                          ]}
                        >
                          <Text style={styles.feedbackSpeaker}>
                            {entry.speaker.toUpperCase()}
                          </Text>
                          <Text style={styles.feedbackMessageText}>
                            {entry.text === notificationWaiting
                              ? notificationWaiting
                              : entry.text === notificationReceived
                                ? notificationReceived
                                : entry.text}
                          </Text>
                        </View>
                      );
                    },
                  )}
                  {!selectedAssignment.feedback && (
                    <Text style={styles.feedbackEmpty}>
                      No feedback yet. Start the conversation below.
                    </Text>
                  )}
                  <AssignmentAttachments
                    assignmentId={selectedAssignment.id}
                    uploadedBy="ADMIN"
                  />
                  <TextInput
                    multiline
                    onChangeText={setFeedbackDraft}
                    placeholder="Write feedback as admin..."
                    placeholderTextColor="#999999"
                    style={[styles.input, styles.feedbackInput]}
                    value={feedbackDraft}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={feedbackSaving || !feedbackDraft.trim()}
                    onPress={saveFeedback}
                    style={[
                      styles.saveButton,
                      (feedbackSaving || !feedbackDraft.trim()) &&
                        styles.disabledButton,
                    ]}
                  >
                    <Text style={styles.saveText}>
                      {feedbackSaving ? "SAVING..." : "ADD FEEDBACK"}
                    </Text>
                    <Ionicons name="send" size={17} color="#FFFFFF" />
                  </Pressable>
                </KeyboardAwareScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>

      <SignOutPrompt
        visible={signOutPromptOpen}
        onCancel={() => setSignOutPromptOpen(false)}
        onConfirm={() => {
          signOut();
          router.replace("/sign-in");
        }}
      />
    </KeyboardAwareScrollView>
  ) : null;
}

const styles = mergeStyleSheets(
  StyleSheet.create({
    content: {
      backgroundColor: "#0A0A0A",
      flexGrow: 1,
      paddingBottom: 48,
      paddingHorizontal: 32,
      paddingTop: 18,
    },
    container: {
      flex: 1,
      backgroundColor: "#FFFFFF",

      fontFamily: "Sora",
    },
    header: {
      alignItems: "center",
      borderBottomColor: "#2A2A2A",
      borderBottomWidth: 1,
      flexDirection: "row",
      justifyContent: "space-between",
      marginBottom: 30,
      paddingBottom: 17,
    },
    brandGroup: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 18,
    },
    brandName: { fontSize: 19, fontWeight: "800", letterSpacing: 0.2 },
    brandFirst: { color: "#FFFFFF" },
    brandStop: {
      color: "#9C9C9C",
      fontSize: 13,
      fontWeight: "500",
      letterSpacing: 2,
    },
    adminMark: {
      alignItems: "center",
      backgroundColor: "#1A1A1A",
      borderColor: "#333333",
      borderRadius: 999,
      borderWidth: 1,
      flexDirection: "row",
      gap: 7,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    adminMarkText: {
      color: "#C4C4C4",
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1,
    },
    signOutButton: {
      alignItems: "center",
      borderColor: "#333333",
      borderRadius: 999,
      borderWidth: 1,
      flexDirection: "row",
      gap: 7,
      paddingHorizontal: 13,
      paddingVertical: 9,
    },
    signOutText: {
      color: "#C4C4C4",
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 0.9,
    },
    pageIntro: {
      alignItems: "flex-end",
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      marginBottom: 23,
    },
    introActions: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 9,
      marginTop: 12,
    },
    manageAccountsButton: {
      alignItems: "center",
      backgroundColor: "#242424",
      borderRadius: 999,
      flexDirection: "row",
      gap: 7,
      justifyContent: "center",
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    manageAccountsButtonText: {
      color: "#FFFFFF",
      fontSize: 10,
      fontWeight: "900",
      letterSpacing: 0.8,
    },
    broadcastButton: {
      alignItems: "center",
      backgroundColor: "#ED1C24",
      borderRadius: 999,
      flexDirection: "row",
      gap: 7,
      justifyContent: "center",
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    broadcastButtonText: {
      color: "#FFFFFF",
      fontSize: 10,
      fontWeight: "900",
      letterSpacing: 0.8,
    },
    kicker: {
      color: "#9C9C9C",
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.8,
      marginBottom: 9,
    },
    heading: {
      color: "#FFFFFF",
      fontSize: 32,
      fontWeight: "700",
      letterSpacing: -0.6,
      marginBottom: 7,
    },
    intro: {
      color: "#9C9C9C",
      fontSize: 14,
      lineHeight: 21,
      marginBottom: 0,
      maxWidth: 520,
    },
    liveBadge: {
      alignItems: "center",
      backgroundColor: "#141414",
      borderColor: "#2A2A2A",
      borderRadius: 999,
      borderWidth: 1,
      flexDirection: "row",
      gap: 8,
      marginBottom: 3,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    liveDot: {
      backgroundColor: "#14AE5C",
      borderRadius: 4,
      height: 7,
      width: 7,
    },
    liveText: {
      color: "#C4C4C4",
      fontSize: 10,
      fontWeight: "700",
      letterSpacing: 1,
    },
    kpiGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 12,
      marginBottom: 27,
    },
    kpiCard: {
      backgroundColor: "#141414",
      borderColor: "#2A2A2A",
      borderRadius: 12,
      borderWidth: 1,
      flexBasis: 180,
      flexGrow: 1,
      minHeight: 112,
      paddingHorizontal: 17,
      paddingVertical: 15,
    },
    attentionKpi: { borderColor: "#4A2424" },
    kpiLabel: {
      color: "#9C9C9C",
      fontSize: 10,
      fontWeight: "700",
      letterSpacing: 1.25,
    },
    kpiValue: {
      color: "#FFFFFF",
      fontSize: 30,
      fontWeight: "700",
      marginTop: 7,
    },
    kpiSub: { color: "#858585", fontSize: 11, marginTop: 2 },
    sectionHeader: {
      alignItems: "center",
      borderBottomColor: "#383838",
      borderBottomWidth: 1,
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      paddingBottom: 12,
    },
    sectionTitle: {
      color: "#FFFFFF",
      fontSize: 11,
      fontWeight: "800",
      letterSpacing: 1.5,
    },
    sectionSub: { color: "#8A8A8A", fontSize: 12, marginTop: 6 },
    count: {
      color: "#9C9C9C",
      fontSize: 10,
      fontWeight: "700",
      letterSpacing: 1,
    },
    toolbar: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 12,
      justifyContent: "space-between",
      paddingVertical: 13,
    },
    searchBox: {
      alignItems: "center",
      backgroundColor: "#141414",
      borderColor: "#333333",
      borderRadius: 8,
      borderWidth: 1,
      flexDirection: "row",
      gap: 9,
      maxWidth: 440,
      minHeight: 42,
      paddingHorizontal: 12,
      width: "100%",
    },
    searchInput: {
      color: "#FFFFFF",
      flex: 1,
      fontSize: 13,
      minWidth: 0,
      paddingVertical: 8,
    },
    sortHint: {
      color: "#777777",
      fontSize: 10,
      fontWeight: "700",
      letterSpacing: 1,
    },
    layoutToggle: { alignItems: "center", flexDirection: "row", gap: 6 },
    layoutButton: {
      borderColor: "#333333",
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    layoutButtonActive: { backgroundColor: "#242424", borderColor: "#555555" },
    layoutButtonText: {
      color: "#858585",
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 0.5,
    },
    layoutButtonTextActive: { color: "#FFFFFF" },
    userList: { gap: 8, paddingTop: 2 },
    userRow: {
      alignItems: "center",
      backgroundColor: "#111111",
      borderColor: "#242424",
      borderRadius: 10,
      borderWidth: 1,
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 12,
      minHeight: 76,
      paddingHorizontal: 14,
      paddingVertical: 11,
    },
    selectedUserRow: { backgroundColor: "#171717", borderColor: "#5A2929" },
    userGrid: { flexDirection: "row", flexWrap: "wrap" },
    userGridItem: { flexBasis: 300, flexGrow: 1, minWidth: 260 },
    avatar: {
      alignItems: "center",
      backgroundColor: "#242424",
      borderRadius: 22,
      height: 42,
      justifyContent: "center",
      width: 42,
    },
    avatarText: { color: "#E5E5E5", fontSize: 13, fontWeight: "800" },
    userDetails: { flex: 1, minWidth: 130 },
    userName: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
    userMeta: { color: "#8F8F8F", fontSize: 11, marginTop: 4 },
    adminBadge: { color: "#ED1C24", fontWeight: "900" },
    reviewButton: {
      alignItems: "center",
      backgroundColor: "#242424",
      borderColor: "#3A3A3A",
      borderRadius: 999,
      borderWidth: 1,
      flexDirection: "row",
      gap: 6,
      justifyContent: "center",
      minHeight: 34,
      paddingHorizontal: 12,
    },
    reviewText: {
      color: "#E0E0E0",
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 0.8,
    },
    assignButton: {
      alignItems: "center",
      backgroundColor: "#FFFFFF",
      borderRadius: 999,
      flexDirection: "row",
      gap: 3,
      height: 34,
      justifyContent: "center",
      paddingHorizontal: 12,
    },
    assignText: {
      color: "#0A0A0A",
      fontSize: 9,
      fontWeight: "900",
      letterSpacing: 0.8,
    },
    assignmentPanel: {
      backgroundColor: "#101010",
      borderColor: "#2A2A2A",
      borderRadius: 0,
      borderWidth: 1,
      marginBottom: 8,
      marginTop: -2,
      padding: 16,
    },
    assignmentPanelHeader: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      marginBottom: 13,
    },
    assignmentPanelTitle: {
      color: "#FFFFFF",
      fontSize: 11,
      fontWeight: "800",
      letterSpacing: 1.1,
    },
    assignmentPanelSub: { color: "#858585", fontSize: 11, marginTop: 4 },
    filterButton: {
      alignItems: "center",
      borderColor: "#494949",
      borderRadius: 999,
      borderWidth: 1,
      flexDirection: "row",
      gap: 6,
      paddingHorizontal: 11,
      paddingVertical: 8,
    },
    filterButtonActive: { backgroundColor: "#FFFFFF", borderColor: "#FFFFFF" },
    filterText: {
      color: "#C4C4C4",
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 0.7,
    },
    filterTextActive: { color: "#0A0A0A" },
    assignmentToolbar: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      marginBottom: 11,
    },
    assignmentToolbarLabel: {
      color: "#777777",
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 1,
      marginRight: 4,
    },
    sortButton: {
      borderColor: "#333333",
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    sortButtonActive: { backgroundColor: "#242424", borderColor: "#555555" },
    sortButtonText: {
      color: "#858585",
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 0.6,
    },
    sortButtonTextActive: { color: "#FFFFFF" },
    assignmentEmpty: { color: "#858585", fontSize: 12, paddingVertical: 12 },
    assignmentRow: {
      backgroundColor: "#151515",
      borderColor: "#2A2A2A",
      borderRadius: 9,
      borderWidth: 1,
      marginBottom: 8,
      padding: 12,
    },
    assignmentTopRow: { flexDirection: "row" },
    assignmentDetails: { flex: 1, marginBottom: 10 },
    expandButton: {
      alignItems: "center",
      borderColor: "#414141",
      borderRadius: 999,
      borderWidth: 1,
      height: 34,
      justifyContent: "center",
      marginLeft: 8,
      width: 34,
    },
    assignmentName: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
    assignmentDescription: {
      color: "#A5A5A5",
      fontSize: 12,
      lineHeight: 17,
      marginTop: 4,
    },
    assignmentDue: {
      color: "#858585",
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 0.8,
      marginTop: 7,
    },
    statusOptions: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
    statusButton: {
      alignItems: "center",
      borderColor: "transparent",
      borderRadius: 999,
      borderWidth: 1,
      minHeight: 28,
      justifyContent: "center",
      paddingHorizontal: 9,
    },
    selectedStatus: { borderColor: "#FFFFFF", borderWidth: 2 },
    statusText: { fontSize: 9, fontWeight: "900", letterSpacing: 0.5 },
    emptyText: { color: "#999999", fontSize: 14, paddingVertical: 22 },
    message: { color: "#FF7B7B", fontSize: 13, marginTop: 20 },
    accountModalBackdrop: {
      alignItems: "center",
      backgroundColor: "rgba(0,0,0,0.55)",
      flex: 1,
      justifyContent: "center",
      padding: 16,
    },
    accountModalCard: {
      backgroundColor: "#FFFFFF",
      borderColor: "#E2E2E2",
      borderRadius: 14,
      borderWidth: 1,
      maxHeight: "92%",
      maxWidth: 680,
      padding: 20,
      width: "100%",
    },
    accountModalHeader: {
      alignItems: "center",
      flexDirection: "row",
      gap: 10,
      marginBottom: 15,
    },
    accountBackButton: {
      alignItems: "center",
      height: 32,
      justifyContent: "center",
      width: 30,
    },
    accountModalTitle: {
      color: "#111111",
      flex: 1,
      fontSize: 19,
      fontWeight: "800",
    },
    accountNotice: { color: "#237346", fontSize: 12, marginBottom: 10 },
    accountSearchBox: {
      alignItems: "center",
      backgroundColor: "#FFFFFF",
      borderColor: "#DADADA",
      borderRadius: 8,
      borderWidth: 1,
      flexDirection: "row",
      gap: 8,
      marginBottom: 8,
      minHeight: 42,
      paddingHorizontal: 11,
    },
    accountSearchInput: {
      color: "#111111",
      flex: 1,
      fontSize: 13,
      minWidth: 0,
      paddingVertical: 8,
    },
    accountList: { maxHeight: 560 },
    accountListRow: {
      alignItems: "center",
      borderBottomColor: "#EAEAEA",
      borderBottomWidth: 1,
      flexDirection: "row",
      gap: 8,
      minHeight: 70,
      paddingVertical: 10,
    },
    accountListDetails: { flex: 1, minWidth: 0 },
    accountListName: { color: "#171717", fontSize: 14, fontWeight: "700" },
    accountListMeta: { color: "#666666", fontSize: 12, marginTop: 3 },
    accountListSub: { color: "#888888", fontSize: 10, marginTop: 3 },
    accountMenuButton: {
      alignItems: "center",
      borderColor: "#DDDDDD",
      borderRadius: 18,
      borderWidth: 1,
      height: 36,
      justifyContent: "center",
      width: 36,
    },
    accountEmptyText: {
      color: "#777777",
      fontSize: 13,
      paddingVertical: 22,
      textAlign: "center",
    },
    addAccountButton: {
      alignItems: "center",
      backgroundColor: "#ED1C24",
      borderRadius: 999,
      flexDirection: "row",
      gap: 6,
      justifyContent: "center",
      marginTop: 13,
      minHeight: 44,
    },
    addAccountButtonText: {
      color: "#FFFFFF",
      fontSize: 10,
      fontWeight: "900",
      letterSpacing: 1,
    },
    accountActionContent: { paddingTop: 4 },
    accountActionName: {
      color: "#111111",
      fontSize: 17,
      fontWeight: "800",
    },
    accountActionMeta: { color: "#777777", fontSize: 12, marginTop: 5 },
    accountActionButton: {
      alignItems: "center",
      backgroundColor: "#F6F6F6",
      borderColor: "#E2E2E2",
      borderRadius: 9,
      borderWidth: 1,
      flexDirection: "row",
      gap: 10,
      marginTop: 18,
      minHeight: 48,
      paddingHorizontal: 13,
    },
    accountActionButtonText: {
      color: "#333333",
      fontSize: 12,
      fontWeight: "800",
    },
    adminCheckboxRow: {
      alignItems: "center",
      borderColor: "#E2E2E2",
      borderRadius: 9,
      borderWidth: 1,
      flexDirection: "row",
      gap: 11,
      marginTop: 10,
      minHeight: 50,
      paddingHorizontal: 13,
      paddingVertical: 9,
    },
    adminCheckbox: {
      alignItems: "center",
      backgroundColor: "#FFFFFF",
      borderColor: "#BDBDBD",
      borderRadius: 4,
      borderWidth: 1,
      height: 22,
      justifyContent: "center",
      width: 22,
    },
    adminCheckboxSelected: {
      backgroundColor: "#ED1C24",
      borderColor: "#ED1C24",
    },
    adminCheckboxCopy: { flex: 1 },
    accountSelfAdminNote: { color: "#777777", fontSize: 10, marginTop: 3 },
    accountDisabledAction: { opacity: 0.65 },
    accountFormScroll: { maxHeight: 640 },
    assignmentFormScroll: { flexShrink: 1, maxHeight: 460 },
    accountFieldLabel: {
      color: "#666666",
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 0.9,
      marginBottom: 5,
      marginTop: 3,
    },
    accountField: {
      backgroundColor: "#FFFFFF",
      borderColor: "#DADADA",
      borderRadius: 8,
      borderWidth: 1,
      color: "#111111",
      fontSize: 14,
      height: 43,
      marginBottom: 9,
      paddingHorizontal: 11,
    },
    accountError: { color: "#B3261E", fontSize: 12, marginTop: 11 },
    accountPrimaryButton: {
      alignItems: "center",
      backgroundColor: "#ED1C24",
      borderRadius: 999,
      justifyContent: "center",
      marginTop: 14,
      minHeight: 44,
      paddingHorizontal: 17,
    },
    accountPrimaryButtonText: {
      color: "#FFFFFF",
      fontSize: 10,
      fontWeight: "900",
      letterSpacing: 0.8,
    },
    accountConfirmContent: { paddingTop: 3 },
    accountConfirmMessage: {
      color: "#333333",
      fontSize: 14,
      lineHeight: 21,
    },
    accountConfirmActions: {
      flexDirection: "row",
      gap: 9,
      justifyContent: "flex-end",
      marginTop: 12,
    },
    accountCancelButton: {
      alignItems: "center",
      borderColor: "#D7D7D7",
      borderRadius: 999,
      borderWidth: 1,
      justifyContent: "center",
      marginTop: 14,
      minHeight: 44,
      paddingHorizontal: 17,
    },
    accountCancelButtonText: {
      color: "#444444",
      fontSize: 10,
      fontWeight: "900",
      letterSpacing: 0.8,
    },
    modalBackdrop: {
      backgroundColor: "rgba(0,0,0,0.76)",
      flex: 1,
      justifyContent: "flex-end",
    },
    keyboardModalFrame: { flex: 1 },
    modalCard: {
      backgroundColor: "#141414",
      borderColor: "#333333",
      flexShrink: 1,
      borderTopLeftRadius: 18,
      borderTopRightRadius: 18,
      borderWidth: 1,
      maxHeight: "95%",
      padding: 24,
      paddingBottom: 36,
    },
    feedbackCard: {
      backgroundColor: "#141414",
      borderColor: "#333333",
      borderTopLeftRadius: 18,
      borderTopRightRadius: 18,
      borderWidth: 1,
      maxHeight: "90%",
      padding: 24,
      paddingBottom: 32,
    },
    feedbackHeading: { flex: 1, paddingRight: 16 },
    feedbackContent: { paddingBottom: 4 },
    feedbackLabel: {
      color: "#858585",
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1,
      marginBottom: 15,
    },
    feedbackDescription: {
      color: "#C4C4C4",
      fontSize: 14,
      lineHeight: 21,
      marginBottom: 24,
    },
    feedbackSectionTitle: {
      color: "#FFFFFF",
      fontSize: 10,
      fontWeight: "900",
      letterSpacing: 1.3,
      marginBottom: 10,
    },
    feedbackMessage: {
      alignSelf: "flex-start",
      backgroundColor: "#202020",
      borderColor: "#333333",
      borderRadius: 10,
      borderWidth: 1,
      marginBottom: 8,
      maxWidth: "86%",
      padding: 11,
    },
    adminMessage: {
      alignSelf: "flex-end",
      backgroundColor: "#302020",
      borderColor: "#633434",
    },
    feedbackSpeaker: {
      color: "#9C9C9C",
      fontSize: 9,
      fontWeight: "900",
      letterSpacing: 1,
      marginBottom: 4,
    },
    feedbackMessageText: { color: "#E5E5E5", fontSize: 13, lineHeight: 18 },
    feedbackEmpty: { color: "#999999", fontSize: 12, marginBottom: 12 },
    feedbackInput: { height: 78, marginTop: 10, paddingTop: 13 },
    modalHeader: {
      alignItems: "flex-start",
      flexDirection: "row",
      justifyContent: "space-between",
      marginBottom: 24,
    },
    detailHeaderActions: {
      alignItems: "center",
      flexDirection: "row",
      gap: 12,
    },
    editButton: { alignItems: "center", flexDirection: "row", gap: 4 },
    editButtonText: {
      color: "#E5E5E5",
      fontSize: 10,
      fontWeight: "900",
      letterSpacing: 0.7,
    },
    modalKicker: {
      color: "#9C9C9C",
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.5,
      marginBottom: 7,
    },
    modalTitle: { color: "#FFFFFF", fontSize: 24, fontWeight: "800" },
    input: {
      backgroundColor: "#1A1A1A",
      borderColor: "#383838",
      borderRadius: 9,
      borderWidth: 1,
      color: "#FFFFFF",
      fontSize: 15,
      height: 53,
      marginBottom: 13,
      paddingHorizontal: 14,
    },
    descriptionInput: { height: 92, paddingTop: 14, textAlignVertical: "top" },
    inputLabel: {
      color: "#9C9C9C",
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.2,
      marginBottom: 8,
    },
    saveButton: {
      alignItems: "center",
      backgroundColor: "#FFFFFF",
      borderRadius: 999,
      flexDirection: "row",
      height: 50,
      justifyContent: "space-between",
      marginTop: 11,
      paddingHorizontal: 18,
    },
    notifyButton: {
      alignItems: "center",
      alignSelf: "flex-end",
      backgroundColor: "#242424",
      borderColor: "#474747",
      borderRadius: 999,
      borderWidth: 1,
      flexDirection: "row",
      gap: 7,
      height: 42,
      justifyContent: "center",
      marginBottom: 23,
      paddingHorizontal: 14,
    },
    notificationMessage: {
      alignSelf: "center",
      backgroundColor: "#242020",
      borderColor: "#4A3030",
      borderWidth: 1,
      maxWidth: "100%",
    },
    disabledButton: { opacity: 0.55 },
    saveText: {
      color: "#0A0A0A",
      fontSize: 11,
      fontWeight: "900",
      letterSpacing: 1.2,
    },
    timelineCard: { borderRadius: 10, marginBottom: 12, padding: 14 },
    timelineHeading: {
      alignItems: "flex-start",
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      marginBottom: 13,
    },
    timelineTitle: { fontSize: 11, fontWeight: "800", letterSpacing: 1.1 },
    timelineSubtitle: { fontSize: 10, marginTop: 4 },
    timelineLegend: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 9,
      marginTop: 8,
    },
    legendItem: { alignItems: "center", flexDirection: "row", gap: 4 },
    legendDot: { borderRadius: 4, height: 8, width: 8 },
    legendLabel: { fontSize: 8, fontWeight: "700" },
    timeline: { minWidth: 860, position: "relative" },
    timelineHeaderRow: {
      alignItems: "center",
      flexDirection: "row",
      paddingBottom: 8,
    },
    timelineTaskHeader: {
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 0.8,
      width: 190,
    },
    timelineMonthHeader: { flex: 1, flexDirection: "row" },
    timelineMonth: {
      flex: 1,
      fontSize: 9,
      fontWeight: "800",
      textAlign: "center",
    },
    timelineRow: { alignItems: "center", flexDirection: "row", minHeight: 52 },
    timelineTask: { justifyContent: "center", paddingRight: 10, width: 190 },
    timelineTaskName: { fontSize: 11, fontWeight: "700" },
    timelineTaskDue: { fontSize: 8, fontWeight: "700", marginTop: 3 },
    timelineMonths: { flex: 1, flexDirection: "row", height: 36 },
    timelineMonthCell: {
      alignItems: "center",
      justifyContent: "center",
      width: `${100 / 12}%`,
    },
    timelineBar: { height: 17, width: "100%" },
    timelineBarStart: { borderBottomLeftRadius: 9, borderTopLeftRadius: 9 },
    timelineBarEnd: { borderBottomRightRadius: 9, borderTopRightRadius: 9 },
    timelineBarMarker: {
      borderRadius: 4,
      height: 7,
      left: 4,
      position: "absolute",
      top: 5,
      width: 7,
    },
    timelineTodayLine: {
      backgroundColor: "#ED1C24",
      bottom: 0,
      position: "absolute",
      top: 0,
      width: 2,
      zIndex: 2,
    },
    timelineHint: { fontSize: 10, marginTop: 10 },
  }),
  StyleSheet.create({
    content: { backgroundColor: "#F6F6F6" },
    header: { borderBottomColor: "#E2E2E2" },
    brandFirst: { color: "#111111" },
    brandStop: { color: "#777777" },
    adminMark: { backgroundColor: "#FFFFFF", borderColor: "#E1E1E1" },
    adminMarkText: { color: "#555555" },
    signOutButton: { borderColor: "#DDDDDD" },
    signOutText: { color: "#555555" },
    kicker: { color: "#737373" },
    heading: { color: "#111111" },
    intro: { color: "#666666" },
    liveBadge: { backgroundColor: "#FFFFFF", borderColor: "#E2E2E2" },
    liveText: { color: "#555555" },
    kpiCard: { backgroundColor: "#FFFFFF", borderColor: "#E1E1E1" },
    attentionKpi: { borderColor: "#EBC9C9" },
    kpiLabel: { color: "#777777" },
    kpiValue: { color: "#111111" },
    kpiSub: { color: "#777777" },
    sectionHeader: { borderBottomColor: "#DADADA" },
    sectionTitle: { color: "#111111" },
    sectionSub: { color: "#707070" },
    count: { color: "#777777" },
    searchBox: { backgroundColor: "#FFFFFF", borderColor: "#DDDDDD" },
    searchInput: { color: "#111111" },
    sortHint: { color: "#777777" },
    layoutButton: { borderColor: "#DDDDDD" },
    layoutButtonActive: { backgroundColor: "#EFEFEF", borderColor: "#C9C9C9" },
    layoutButtonText: { color: "#777777" },
    layoutButtonTextActive: { color: "#111111" },
    userRow: { backgroundColor: "#FFFFFF", borderColor: "#E3E3E3" },
    selectedUserRow: { backgroundColor: "#FFF8F8", borderColor: "#E9B6B6" },
    avatar: { backgroundColor: "#F7E6E6" },
    avatarText: { color: "#B53D36" },
    userName: { color: "#171717" },
    userMeta: { color: "#777777" },
    reviewButton: { backgroundColor: "#F5F5F5", borderColor: "#DDDDDD" },
    reviewText: { color: "#444444" },
    assignButton: { backgroundColor: "#ED1C24" },
    assignText: { color: "#FFFFFF" },
    assignmentPanel: {
      backgroundColor: "#FFFFFF",
      borderColor: "#ED1C24",
      borderRadius: 10,
    },
    assignmentPanelTitle: { color: "#333333" },
    assignmentPanelSub: { color: "#777777" },
    filterButton: { borderColor: "#D2D2D2" },
    filterButtonActive: { backgroundColor: "#ED1C24", borderColor: "#ED1C24" },
    filterText: { color: "#555555" },
    filterTextActive: { color: "#FFFFFF" },
    assignmentToolbarLabel: { color: "#777777" },
    sortButton: { borderColor: "#DDDDDD" },
    sortButtonActive: { backgroundColor: "#F1F1F1", borderColor: "#BBBBBB" },
    sortButtonText: { color: "#777777" },
    sortButtonTextActive: { color: "#222222" },
    assignmentEmpty: { color: "#777777" },
    assignmentRow: { backgroundColor: "#FFFFFF", borderColor: "#E2E2E2" },
    expandButton: { borderColor: "#E5B7B7" },
    assignmentName: { color: "#171717" },
    assignmentDescription: { color: "#606060" },
    assignmentDue: { color: "#777777" },
    selectedStatus: { borderColor: "#222222" },
    emptyText: { color: "#666666" },
    message: { color: "#B53D36" },
    modalBackdrop: { backgroundColor: "rgba(20,20,20,0.42)" },
    modalCard: { backgroundColor: "#FFFFFF", borderColor: "#E2E2E2" },
    feedbackCard: { backgroundColor: "#FFFFFF", borderColor: "#E2E2E2" },
    feedbackLabel: { color: "#777777" },
    feedbackDescription: { color: "#444444" },
    feedbackSectionTitle: { color: "#111111" },
    feedbackMessage: { backgroundColor: "#F3F3F3", borderColor: "#E5E5E5" },
    adminMessage: { backgroundColor: "#FBEDED", borderColor: "#F0D0D0" },
    feedbackSpeaker: { color: "#777777" },
    feedbackMessageText: { color: "#222222" },
    feedbackEmpty: { color: "#777777" },
    editButtonText: { color: "#333333" },
    modalKicker: { color: "#777777" },
    modalTitle: { color: "#111111" },
    input: {
      backgroundColor: "#FFFFFF",
      borderColor: "#D8D8D8",
      color: "#111111",
    },
    inputLabel: { color: "#777777" },
    saveButton: { backgroundColor: "#ED1C24" },
    notifyButton: { backgroundColor: "#ED1C24", borderColor: "#ED1C24" },
    notificationMessage: { backgroundColor: "#FFF0EE", borderColor: "#cc6666" },
    saveText: { color: "#FFFFFF" },
    timelineCard: {
      backgroundColor: "#FFFFFF",
      borderColor: "#E1E1E1",
      borderRadius: 10,
      marginBottom: 12,
      padding: 14,
    },
    timelineHeading: {
      alignItems: "flex-start",
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      marginBottom: 13,
    },
    timelineTitle: {
      color: "#222222",
      fontSize: 11,
      fontWeight: "800",
      letterSpacing: 1.1,
    },
    timelineSubtitle: { color: "#777777", fontSize: 10, marginTop: 4 },
    timelineLegend: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 9,
      marginTop: 8,
    },
    legendItem: { alignItems: "center", flexDirection: "row", gap: 4 },
    legendDot: { borderRadius: 4, height: 8, width: 8 },
    legendLabel: { color: "#666666", fontSize: 8, fontWeight: "700" },
    timeline: { minWidth: 860, position: "relative" },
    timelineHeaderRow: {
      alignItems: "center",
      borderBottomColor: "#DADADA",
      borderBottomWidth: 1,
      flexDirection: "row",
      paddingBottom: 8,
    },
    timelineTaskHeader: {
      color: "#777777",
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 0.8,
      width: 190,
    },
    timelineMonthHeader: { flex: 1, flexDirection: "row" },
    timelineMonth: {
      color: "#777777",
      flex: 1,
      fontSize: 9,
      fontWeight: "800",
      textAlign: "center",
    },
    timelineRow: {
      alignItems: "center",
      borderBottomColor: "#EEEEEE",
      borderBottomWidth: 1,
      flexDirection: "row",
      minHeight: 52,
    },
    timelineTask: { justifyContent: "center", paddingRight: 10, width: 190 },
    timelineTaskName: { color: "#222222", fontSize: 11, fontWeight: "700" },
    timelineTaskDue: {
      color: "#777777",
      fontSize: 8,
      fontWeight: "700",
      marginTop: 3,
    },
    timelineMonths: { flex: 1, flexDirection: "row", height: 36 },
    timelineMonthCell: {
      alignItems: "center",
      borderLeftColor: "#F0F0F0",
      borderLeftWidth: 1,
      justifyContent: "center",
      width: `${100 / 12}%`,
    },
    timelineBar: { height: 17, width: "100%" },
    timelineBarStart: { borderBottomLeftRadius: 9, borderTopLeftRadius: 9 },
    timelineBarEnd: { borderBottomRightRadius: 9, borderTopRightRadius: 9 },
    timelineBarMarker: {
      backgroundColor: "rgba(255,255,255,0.9)",
      borderRadius: 4,
      height: 7,
      left: 4,
      position: "absolute",
      top: 5,
      width: 7,
    },
    timelineTodayLine: {
      backgroundColor: "#ED1C24",
      bottom: 0,
      position: "absolute",
      top: 0,
      width: 2,
      zIndex: 2,
    },
    timelineHint: { color: "#777777", fontSize: 10, marginTop: 10 },
  }),
);