import mysql, {
  type Pool,
  type ResultSetHeader,
  type RowDataPacket,
} from "mysql2/promise";

export interface UserRecord extends RowDataPacket {
  id: number;
  firstname: string;
  surname: string;
  username: string;
  admin: boolean;
  facility: string;
  email: string;
  password?: string;
}

export interface AssignmentRecord extends RowDataPacket {
  assigned_to_user_id: number | null;
  id: number;
  name: string;
  description: string;
  feedback: string | null;
  status: number;
  facility: string;
  end_date: string;
  date_created: string;
  important: 0 | 1 | 2;
}

export interface AssignmentAttachment extends RowDataPacket {
  id: number;
  assignment_id: number;
  filename: string;
  mime_type: string;
  file_size: number;
  uploaded_by: "ADMIN" | "USER";
  date_created: string;
}

export interface AssignmentAttachmentWithContent extends AssignmentAttachment {
  file_data: Buffer;
}

export interface FacilityRecord extends RowDataPacket {
  id: number;
  name: string;
  location: string;
}

export interface UserInput {
  firstname: string;
  surname: string;
  password: string;
  username: string;
  admin?: boolean;
  facility: string;
  email: string;
}

export interface UserProfileInput {
  firstname: string;
  surname: string;
  username: string;
  facility: string;
  email: string;
}

export interface AssignmentInput {
  assigned_to_user_id: number;
  name: string;
  description: string;
  feedback?: string | null;
  status?: number;
  facility: string;
  end_date: string;
  important?: 0 | 1 | 2;
}

export interface FacilityInput {
  name: string;
  location: string;
}

function normalizeUser(user: UserRecord): UserRecord {
  return { ...user, admin: Boolean(user.admin) };
}

let pool: Pool | undefined;

export function getPool(): Pool {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.MYSQL_HOST || "db80761.public.databaseasp.net",
      port: Number(process.env.MYSQL_PORT || 3306),
      user: process.env.MYSQL_USER || "db80761",
      password: process.env.MYSQL_PASSWORD || "Ez3@7M?sG=p2",
      database: process.env.MYSQL_DATABASE || "db80761",
      waitForConnections: true,
      connectionLimit: Number(process.env.MYSQL_CONNECTION_LIMIT || 10),
      dateStrings: true,
    });
  }

  return pool;
}

export async function closeDatabase(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}

export async function testConnection(): Promise<boolean> {
  const connection = await getPool().getConnection();
  connection.release();
  return true;
}

export async function createTables(): Promise<void> {
  const database = getPool();

  await database.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INT NOT NULL AUTO_INCREMENT,
      firstname VARCHAR(100) NOT NULL,
      surname VARCHAR(100) NOT NULL,
      password VARCHAR(255) NOT NULL,
      username VARCHAR(100) NOT NULL,
      admin BOOLEAN NOT NULL DEFAULT FALSE,
      facility VARCHAR(150) NOT NULL,
      email VARCHAR(255) NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_users_username (username),
      UNIQUE KEY uq_users_email (email)
    )
  `);

  await database.execute(`
    CREATE TABLE IF NOT EXISTS assignments (
      id INT NOT NULL AUTO_INCREMENT,
      name VARCHAR(255) NOT NULL,
      description TEXT NOT NULL,
      feedback TEXT,
      status INT NOT NULL DEFAULT 0,
      facility VARCHAR(150) NOT NULL,
      end_date DATETIME NOT NULL,
      date_created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      important TINYINT NOT NULL DEFAULT 0,
      assigned_to_user_id INT NULL,
      PRIMARY KEY (id)
    )
  `);

  await database.execute(
    "ALTER TABLE assignments MODIFY important TINYINT NOT NULL DEFAULT 0",
  );
  try {
    await database.execute(
      "ALTER TABLE assignments ADD COLUMN assigned_to_user_id INT NULL",
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ER_DUP_FIELDNAME")
      throw error;
  }

  await database.execute(`
    CREATE TABLE IF NOT EXISTS facilities (
      id INT NOT NULL AUTO_INCREMENT,
      name VARCHAR(255) NOT NULL,
      location VARCHAR(255) NOT NULL,
      PRIMARY KEY (id)
    )
  `);

  await database.execute(`
    CREATE TABLE IF NOT EXISTS assignment_attachments (
      id INT NOT NULL AUTO_INCREMENT,
      assignment_id INT NOT NULL,
      filename VARCHAR(255) NOT NULL,
      mime_type VARCHAR(150) NOT NULL,
      file_size BIGINT NOT NULL,
      uploaded_by VARCHAR(20) NOT NULL,
      file_data LONGBLOB NOT NULL,
      date_created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_assignment_attachments_assignment (assignment_id)
    )
  `);
}

export async function listUsers(): Promise<UserRecord[]> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    "SELECT id, firstname, surname, username, admin, facility, email FROM users ORDER BY id DESC",
  );

  return (rows as UserRecord[]).map(normalizeUser);
}

export async function getUserById(id: number): Promise<UserRecord | null> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    "SELECT id, firstname, surname, username, admin, facility, email FROM users WHERE id = ?",
    [id],
  );

  const users = rows as UserRecord[];
  return users[0] ? normalizeUser(users[0]) : null;
}

export async function getUserPasswordById(id: number): Promise<string | null> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    "SELECT password FROM users WHERE id = ?",
    [id],
  );
  return (rows[0] as { password: string } | undefined)?.password ?? null;
}

export async function updateUserEmail(
  id: number,
  email: string,
): Promise<UserRecord | null> {
  await getPool().execute("UPDATE users SET email = ? WHERE id = ?", [email, id]);
  return getUserById(id);
}

export async function updateUserProfile(
  id: number,
  user: UserProfileInput,
  password?: string,
): Promise<UserRecord | null> {
  if (password === undefined) {
    await getPool().execute(
      `UPDATE users
        SET firstname = ?, surname = ?, username = ?, facility = ?, email = ?
        WHERE id = ?`,
      [user.firstname, user.surname, user.username, user.facility, user.email, id],
    );
  } else {
    await getPool().execute(
      `UPDATE users
        SET firstname = ?, surname = ?, username = ?, facility = ?, email = ?, password = ?
        WHERE id = ?`,
      [user.firstname, user.surname, user.username, user.facility, user.email, password, id],
    );
  }
  return getUserById(id);
}

export async function updateUserAdmin(
  id: number,
  admin: boolean,
): Promise<UserRecord | null> {
  await getPool().execute("UPDATE users SET admin = ? WHERE id = ?", [admin, id]);
  return getUserById(id);
}

export async function updateUserPassword(
  id: number,
  password: string,
): Promise<boolean> {
  const [result] = await getPool().execute<ResultSetHeader>(
    "UPDATE users SET password = ? WHERE id = ?",
    [password, id],
  );
  return result.affectedRows > 0;
}

export async function getUserByUsername(
  username: string,
): Promise<UserRecord | null> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    "SELECT id, firstname, surname, username, admin, facility, email, password FROM users WHERE username = ?",
    [username],
  );

  const users = rows as UserRecord[];
  return users[0] ? normalizeUser(users[0]) : null;
}

export async function getUserByEmail(
  email: string,
): Promise<UserRecord | null> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    "SELECT id, firstname, surname, username, admin, facility, email, password FROM users WHERE email = ?",
    [email],
  );

  const users = rows as UserRecord[];
  return users[0] ? normalizeUser(users[0]) : null;
}

export async function createUser(user: UserInput): Promise<UserRecord | null> {
  const [result] = await getPool().execute<ResultSetHeader>(
    `INSERT INTO users
      (firstname, surname, password, username, admin, facility, email)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      user.firstname,
      user.surname,
      user.password,
      user.username,
      user.admin ?? false,
      user.facility,
      user.email,
    ],
  );

  return getUserById(result.insertId);
}

export async function updateUser(
  id: number,
  user: UserInput,
): Promise<UserRecord | null> {
  const [result] = await getPool().execute<ResultSetHeader>(
    `UPDATE users
      SET firstname = ?, surname = ?, password = ?, username = ?,
          admin = ?, facility = ?, email = ?
      WHERE id = ?`,
    [
      user.firstname,
      user.surname,
      user.password,
      user.username,
      user.admin ?? false,
      user.facility,
      user.email,
      id,
    ],
  );

  return result.affectedRows > 0 ? getUserById(id) : null;
}

export async function deleteUser(id: number): Promise<boolean> {
  const [result] = await getPool().execute<ResultSetHeader>(
    "DELETE FROM users WHERE id = ?",
    [id],
  );

  return result.affectedRows > 0;
}

export async function listAssignments(
  facility?: string,
): Promise<AssignmentRecord[]> {
  const query = facility
    ? "SELECT * FROM assignments WHERE facility = ? ORDER BY end_date ASC"
    : "SELECT * FROM assignments ORDER BY end_date ASC";

  const [rows] = await getPool().execute<RowDataPacket[]>(
    query,
    facility ? [facility] : [],
  );
  return rows as AssignmentRecord[];
}

export async function listUserAssignments(
  userId: number,
): Promise<AssignmentRecord[]> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    "SELECT * FROM assignments WHERE assigned_to_user_id = ? ORDER BY end_date ASC",
    [userId],
  );

  return rows as AssignmentRecord[];
}

export async function listUserNotifications(
  userId: number,
): Promise<AssignmentRecord[]> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    "SELECT * FROM assignments WHERE assigned_to_user_id = ? AND important = 1 ORDER BY end_date ASC",
    [userId],
  );

  return rows as AssignmentRecord[];
}

export async function getAssignmentById(
  id: number,
): Promise<AssignmentRecord | null> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    "SELECT * FROM assignments WHERE id = ?",
    [id],
  );

  const assignments = rows as AssignmentRecord[];
  return assignments[0] ?? null;
}

export async function createAssignment(
  assignment: AssignmentInput,
): Promise<AssignmentRecord | null> {
  const [result] = await getPool().execute<ResultSetHeader>(
    `INSERT INTO assignments
      (name, description, feedback, status, facility, end_date, important, assigned_to_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      assignment.name,
      assignment.description,
      assignment.feedback ?? null,
      assignment.status ?? 0,
      assignment.facility,
      assignment.end_date,
      assignment.important ?? false,
      assignment.assigned_to_user_id,
    ],
  );

  return getAssignmentById(result.insertId);
}

export async function createBroadcastAssignments(
  assignment: Omit<AssignmentInput, "assigned_to_user_id" | "facility">,
): Promise<number> {
  const connection = await getPool().getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const [users] = await connection.execute<RowDataPacket[]>(
      "SELECT id, facility FROM users",
    );
    if (users.length === 0) {
      await connection.rollback();
      transactionStarted = false;
      return 0;
    }

    const placeholders = users.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
    const values = users.flatMap((user) => [
      assignment.name,
      assignment.description,
      assignment.feedback ?? null,
      assignment.status ?? 0,
      user.facility,
      assignment.end_date,
      assignment.important ?? 0,
      user.id,
    ]);
    const [result] = await connection.execute<ResultSetHeader>(
      `INSERT INTO assignments
        (name, description, feedback, status, facility, end_date, important, assigned_to_user_id)
        VALUES ${placeholders}`,
      values,
    );

    await connection.commit();
    transactionStarted = false;
    return result.affectedRows;
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function updateAssignment(
  id: number,
  assignment: AssignmentInput,
): Promise<AssignmentRecord | null> {
  const [result] = await getPool().execute<ResultSetHeader>(
    `UPDATE assignments
      SET name = ?, description = ?, feedback = ?, status = ?,
          facility = ?, end_date = ?, important = ?
      WHERE id = ?`,
    [
      assignment.name,
      assignment.description,
      assignment.feedback ?? null,
      assignment.status ?? 0,
      assignment.facility,
      assignment.end_date,
      assignment.important ?? false,
      id,
    ],
  );

  return result.affectedRows > 0 ? getAssignmentById(id) : null;
}

export async function updateAssignmentStatus(
  id: number,
  status: number,
): Promise<AssignmentRecord | null> {
  if (!Number.isInteger(status) || status < 0 || status > 3) {
    throw new Error("Assignment status must be an integer from 0 to 3");
  }

  const existingAssignment = await getAssignmentById(id);
  if (!existingAssignment) {
    return null;
  }

  await getPool().execute("UPDATE assignments SET status = ? WHERE id = ?", [
    status,
    id,
  ]);

  return getAssignmentById(id);
}

export async function updateUserAssignmentStatus(
  id: number,
  userId: number,
  status: number,
): Promise<AssignmentRecord | null> {
  const existingAssignment = await getAssignmentById(id);
  if (!existingAssignment || existingAssignment.assigned_to_user_id !== userId)
    return null;
  return updateAssignmentStatus(id, status);
}

export async function listAssignmentAttachments(
  assignmentId: number,
): Promise<AssignmentAttachment[]> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    `SELECT id, assignment_id, filename, mime_type, file_size, uploaded_by, date_created
      FROM assignment_attachments WHERE assignment_id = ? ORDER BY date_created ASC, id ASC`,
    [assignmentId],
  );
  return rows as AssignmentAttachment[];
}

export async function getAssignmentAttachment(
  assignmentId: number,
  attachmentId: number,
): Promise<AssignmentAttachmentWithContent | null> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    `SELECT id, assignment_id, filename, mime_type, file_size, uploaded_by, date_created, file_data
      FROM assignment_attachments WHERE assignment_id = ? AND id = ?`,
    [assignmentId, attachmentId],
  );
  return (rows[0] as AssignmentAttachmentWithContent | undefined) ?? null;
}

export async function createAssignmentAttachment(
  assignmentId: number,
  filename: string,
  mimeType: string,
  uploadedBy: "ADMIN" | "USER",
  fileData: Buffer,
): Promise<AssignmentAttachment | null> {
  const [result] = await getPool().execute<ResultSetHeader>(
    `INSERT INTO assignment_attachments
      (assignment_id, filename, mime_type, file_size, uploaded_by, file_data)
      VALUES (?, ?, ?, ?, ?, ?)`,
    [assignmentId, filename, mimeType, fileData.length, uploadedBy, fileData],
  );
  const [rows] = await getPool().execute<RowDataPacket[]>(
    `SELECT id, assignment_id, filename, mime_type, file_size, uploaded_by, date_created
      FROM assignment_attachments WHERE id = ?`,
    [result.insertId],
  );
  return (rows[0] as AssignmentAttachment | undefined) ?? null;
}

export async function updateAssignmentFeedback(
  id: number,
  feedback: string,
): Promise<AssignmentRecord | null> {
  const existingAssignment = await getAssignmentById(id);
  if (!existingAssignment) {
    return null;
  }

  await getPool().execute("UPDATE assignments SET feedback = ? WHERE id = ?", [
    feedback,
    id,
  ]);

  return getAssignmentById(id);
}

export async function appendUserAssignmentMessage(
  id: number,
  userId: number,
  message: string,
): Promise<AssignmentRecord | null> {
  const existingAssignment = await getAssignmentById(id);
  if (!existingAssignment || existingAssignment.assigned_to_user_id !== userId)
    return null;

  const formattedMessage = `<#USER#>${message.trim()}<(#USER#)>`;
  await getPool().execute(
    `UPDATE assignments
      SET feedback = CONCAT(COALESCE(NULLIF(feedback, ''), ''),
        CASE WHEN feedback IS NULL OR feedback = '' THEN '' ELSE '\\n' END, ?)
      WHERE id = ? AND assigned_to_user_id = ?`,
    [formattedMessage, id, userId],
  );

  return getAssignmentById(id);
}

export async function updateAssignmentDetails(
  id: number,
  description: string,
  endDate: string,
): Promise<AssignmentRecord | null> {
  const existingAssignment = await getAssignmentById(id);
  if (!existingAssignment) return null;
  await getPool().execute(
    "UPDATE assignments SET description = ?, end_date = ? WHERE id = ?",
    [description, endDate, id],
  );
  return getAssignmentById(id);
}

export async function notifyAssignment(
  id: number,
): Promise<AssignmentRecord | null> {
  const existingAssignment = await getAssignmentById(id);
  if (!existingAssignment) return null;
  const notification =
    "<#NOTIFICATION#>Notification waiting for response<(#NOTIFICATION#)>";
  const feedback = existingAssignment.feedback?.trim();
  const nextFeedback = feedback?.includes(notification)
    ? feedback
    : `${feedback ? `${feedback}\n` : ""}${notification}`;
  await getPool().execute(
    "UPDATE assignments SET feedback = ?, important = 1 WHERE id = ?",
    [nextFeedback, id],
  );
  return getAssignmentById(id);
}

export async function acknowledgeAssignmentNotification(
  id: number,
): Promise<AssignmentRecord | null> {
  const existingAssignment = await getAssignmentById(id);
  if (!existingAssignment) return null;
  const feedback = existingAssignment.feedback?.replace(
    /<#NOTIFICATION#>Notification waiting for response<\(#NOTIFICATION#\)>/g,
    "<#NOTIFICATION#>Notification received<(#NOTIFICATION#)>",
  );
  await getPool().execute(
    "UPDATE assignments SET feedback = ?, important = 0 WHERE id = ?",
    [feedback ?? null, id],
  );
  return getAssignmentById(id);
}

export async function acknowledgeUserAssignmentNotification(
  id: number,
  userId: number,
): Promise<AssignmentRecord | null> {
  const existingAssignment = await getAssignmentById(id);
  if (!existingAssignment || existingAssignment.assigned_to_user_id !== userId)
    return null;

  await getPool().execute(
    `UPDATE assignments
      SET feedback = REPLACE(COALESCE(feedback, ''),
        '<#NOTIFICATION#>Notification waiting for response<(#NOTIFICATION#)>',
        '<#NOTIFICATION#>Notification received<(#NOTIFICATION#)>'), important = 0
      WHERE id = ? AND assigned_to_user_id = ?`,
    [id, userId],
  );

  return getAssignmentById(id);
}

export async function deleteAssignment(id: number): Promise<boolean> {
  const [result] = await getPool().execute<ResultSetHeader>(
    "DELETE FROM assignments WHERE id = ?",
    [id],
  );

  return result.affectedRows > 0;
}

export async function listFacilities(): Promise<FacilityRecord[]> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    "SELECT id, name, location FROM facilities ORDER BY name ASC",
  );

  return rows as FacilityRecord[];
}

export async function getFacilityById(
  id: number,
): Promise<FacilityRecord | null> {
  const [rows] = await getPool().execute<RowDataPacket[]>(
    "SELECT id, name, location FROM facilities WHERE id = ?",
    [id],
  );

  const facilities = rows as FacilityRecord[];
  return facilities[0] ?? null;
}

export async function createFacility(
  facility: FacilityInput,
): Promise<FacilityRecord | null> {
  const [result] = await getPool().execute<ResultSetHeader>(
    "INSERT INTO facilities (name, location) VALUES (?, ?)",
    [facility.name, facility.location],
  );

  return getFacilityById(result.insertId);
}

export async function updateFacility(
  id: number,
  facility: FacilityInput,
): Promise<FacilityRecord | null> {
  const [result] = await getPool().execute<ResultSetHeader>(
    "UPDATE facilities SET name = ?, location = ? WHERE id = ?",
    [facility.name, facility.location, id],
  );

  return result.affectedRows > 0 ? getFacilityById(id) : null;
}

export async function deleteFacility(id: number): Promise<boolean> {
  const [result] = await getPool().execute<ResultSetHeader>(
    "DELETE FROM facilities WHERE id = ?",
    [id],
  );

  return result.affectedRows > 0;
}

export const users = {
  list: listUsers,
  getById: getUserById,
  getPasswordById: getUserPasswordById,
  getByUsername: getUserByUsername,
  getByEmail: getUserByEmail,
  create: createUser,
  update: updateUser,
  updateProfile: updateUserProfile,
  updateAdmin: updateUserAdmin,
  updateEmail: updateUserEmail,
  updatePassword: updateUserPassword,
  remove: deleteUser,
};

export const assignments = {
  list: listAssignments,
  getById: getAssignmentById,
  create: createAssignment,
  createBroadcast: createBroadcastAssignments,
  update: updateAssignment,
  updateStatus: updateAssignmentStatus,
  updateFeedback: updateAssignmentFeedback,
  remove: deleteAssignment,
};

export const facilities = {
  list: listFacilities,
  getById: getFacilityById,
  create: createFacility,
  update: updateFacility,
  remove: deleteFacility,
};