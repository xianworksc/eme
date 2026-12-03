const getRecordKey = (record) => record.id || [
  record.employeeBiometricId,
  record.attendanceDate,
  record.timeIn || "",
  record.timeOut || ""
].join("::");

/**
 * Biometric devices often zero-pad IDs ("002019"), while HR types "2019".
 * Numeric IDs are compared without leading zeros, matching upload behaviour.
 */
export const normalizeBiometricKey = (value) => {
  const biometricId = String(value ?? "").trim();
  return /^\d+$/.test(biometricId) ? biometricId.replace(/^0+(?=\d)/, "") : biometricId;
};

/** Upload fallbacks such as "ID 2019" (or a bare number) are not names. */
export const isPlaceholderEmployeeName = (name, biometricId) => {
  const value = String(name ?? "").trim();
  if (!value) return true;
  if (/^ID\s*[:#-]?\s*\S+$/i.test(value) || /^\d+$/.test(value)) return true;
  return Boolean(biometricId) && normalizeBiometricKey(value) === normalizeBiometricKey(biometricId);
};

const realName = (name, biometricId) => (isPlaceholderEmployeeName(name, biometricId) ? "" : String(name).trim());

/**
 * Groups a month of attendance into one CSC Form 48 per employee.
 *
 * The printed form must carry the employee's name, so a name is resolved
 * before ever falling back to "ID <biometric>":
 *   1. the employee account (CompleteName), matched by user ID or biometric
 *      ID (ignoring leading zeros);
 *   2. `nameDirectory` — every account, including ones not exported as their
 *      own group (e.g. admins who also clock in);
 *   3. a real name stored on any of the attendance records (from the file);
 *   4. only then "ID <biometric>".
 */
export const buildCscForm48Groups = ({ employees, records, yearMonth, nameDirectory = [] }) => {
  const groupsByUserId = new Map();
  const groupsByBiometricId = new Map();

  const directoryByUserId = new Map();
  const directoryByBiometricId = new Map();
  [...nameDirectory, ...employees].forEach((person) => {
    const name = realName(person.employeeName ?? person.CompleteName, person.employeeBiometricId);
    if (!name) return;
    const id = Number(person.id);
    if (Number.isFinite(id)) directoryByUserId.set(id, name);
    const key = normalizeBiometricKey(person.employeeBiometricId);
    if (key && !directoryByBiometricId.has(key)) directoryByBiometricId.set(key, name);
  });

  employees.forEach((employee) => {
    const employeeId = Number(employee.id);
    const biometricId = String(employee.employeeBiometricId || "").trim();
    const group = {
      employeeId: Number.isFinite(employeeId) ? employeeId : null,
      employeeBiometricId: biometricId || null,
      employeeName: realName(employee.employeeName, biometricId),
      yearMonth,
      records: []
    };

    groupsByUserId.set(employeeId, group);

    const key = normalizeBiometricKey(biometricId);
    if (key && !groupsByBiometricId.has(key)) {
      groupsByBiometricId.set(key, group);
    }
  });

  const unmatchedGroups = new Map();

  records.forEach((record) => {
    const userGroup = groupsByUserId.get(Number(record.matchedUserId));
    const biometricId = String(record.employeeBiometricId || "").trim();
    const biometricKey = normalizeBiometricKey(biometricId);
    const targetGroup = userGroup || (biometricKey ? groupsByBiometricId.get(biometricKey) : null);

    if (targetGroup) {
      targetGroup.records.push(record);
      return;
    }

    if (!biometricKey) {
      return;
    }

    if (!unmatchedGroups.has(biometricKey)) {
      unmatchedGroups.set(biometricKey, {
        employeeBiometricId: biometricId,
        employeeName: "",
        yearMonth,
        records: []
      });
    }

    unmatchedGroups.get(biometricKey).records.push(record);
  });

  const uniqueRecords = (groupRecords) => Array.from(
    new Map(groupRecords.map((record) => [getRecordKey(record), record])).values()
  );

  const resolveName = (group) => {
    if (group.employeeName) return group.employeeName;
    if (group.employeeId !== null && group.employeeId !== undefined && directoryByUserId.has(group.employeeId)) {
      return directoryByUserId.get(group.employeeId);
    }
    for (const record of group.records) {
      const linkedName = directoryByUserId.get(Number(record.matchedUserId));
      if (linkedName) return linkedName;
    }
    const byBiometric = directoryByBiometricId.get(normalizeBiometricKey(group.employeeBiometricId));
    if (byBiometric) return byBiometric;
    for (const record of group.records) {
      const fromFile = realName(record.employeeName, record.employeeBiometricId);
      if (fromFile) return fromFile;
    }
    return group.employeeBiometricId ? `ID ${group.employeeBiometricId}` : `ID ${group.employeeId}`;
  };

  const finalize = (group) => {
    const deduped = { ...group, records: uniqueRecords(group.records) };
    return { ...deduped, employeeName: resolveName(deduped) };
  };

  return [
    ...Array.from(groupsByUserId.values()).map(finalize),
    ...Array.from(unmatchedGroups.values()).map(finalize)
  ].filter((group) => group.records.length > 0);
};
