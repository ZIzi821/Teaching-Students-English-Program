const STORAGE_KEY = "vocabStudySessionV1";
const SESSION_VERSION = 1;
const MAX_SESSION_AGE_MS = 24 * 60 * 60 * 1000;

const getSessionKey = (studentId, studyMode, scope) => (
  `${String(studentId || "")}:${String(studyMode || "")}:${String(scope || "default")}`
);

const readStorage = () => {
  try {
    if (typeof wx.getStorageSync !== "function") return {};
    const value = wx.getStorageSync(STORAGE_KEY);
    return value && typeof value === "object" ? value : {};
  } catch (err) {
    return {};
  }
};

const writeStorage = (value) => {
  try {
    if (typeof wx.setStorageSync === "function") wx.setStorageSync(STORAGE_KEY, value);
  } catch (err) {
    // 无法续练时仍可按新的一组继续学习。
  }
};

const isRestorableSnapshot = (snapshot, studentId, studyMode, scope, nowMs = Date.now()) => {
  if (!snapshot || snapshot.version !== SESSION_VERSION) return false;
  if (snapshot.studentId !== String(studentId || "")) return false;
  if (snapshot.studyMode !== String(studyMode || "")) return false;
  if (String(snapshot.scope || "default") !== String(scope || "default")) return false;
  if (!Array.isArray(snapshot.words) || !snapshot.words.length) return false;
  const index = Number(snapshot.index);
  if (!Number.isInteger(index) || index < 0 || index >= snapshot.words.length) return false;
  const savedAtMs = Number(snapshot.savedAtMs);
  if (!savedAtMs || nowMs - savedAtMs < 0 || nowMs - savedAtMs > MAX_SESSION_AGE_MS) return false;
  return true;
};

const readSession = (studentId, studyMode, scope, nowMs = Date.now()) => {
  const sessions = readStorage();
  const key = getSessionKey(studentId, studyMode, scope);
  const snapshot = sessions[key];
  if (!isRestorableSnapshot(snapshot, studentId, studyMode, scope, nowMs)) return null;
  return snapshot;
};

const writeSession = (studentId, studyMode, scope, snapshot) => {
  const key = getSessionKey(studentId, studyMode, scope);
  const sessions = readStorage();
  sessions[key] = Object.assign({}, snapshot, {
    version: SESSION_VERSION,
    studentId: String(studentId || ""),
    studyMode: String(studyMode || ""),
    scope: String(scope || "default"),
    savedAtMs: Date.now(),
  });
  writeStorage(sessions);
};

const clearSession = (studentId, studyMode, scope) => {
  const key = getSessionKey(studentId, studyMode, scope);
  const sessions = readStorage();
  if (!Object.prototype.hasOwnProperty.call(sessions, key)) return;
  delete sessions[key];
  writeStorage(sessions);
};

module.exports = {
  MAX_SESSION_AGE_MS,
  SESSION_VERSION,
  clearSession,
  isRestorableSnapshot,
  readSession,
  writeSession,
};
