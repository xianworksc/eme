/**
 * Philippine Government Salary Schedule for civilian personnel
 * (Salary Standardization Law VI — Executive Order No. 64, s. 2024).
 *
 * Monthly basic salary in pesos, by Salary Grade (SG 1–33) and Step (1–8).
 * SG 33 only has Steps 1–2.
 *
 * Sources:
 *   - Tranche 1 (2024-01-01): DBM National Budget Circular No. 594, Annex A
 *   - Tranche 2 (2025-01-01): DBM National Budget Circular No. 597, Annex A
 *   - Tranche 3 (2026-01-01): DBM National Budget Circular No. 601, Annex A
 *   - Tranche 4 (2027-01-01): EO No. 64, s. 2024, Section 3 (published text has
 *     two typos which are corrected here: SG4 Step 4 = 18,571 and
 *     SG14 Step 5 = 42,040).
 *
 * LGUs apply a percentage of the schedule based on income class (EO 64, Sec. 4)
 * unless the sanggunian fully adopts it — see LGU_RATE_PRESETS below.
 */

export const MIN_SALARY_GRADE = 1;
export const MAX_SALARY_GRADE = 33;
export const MIN_SALARY_STEP = 1;
export const MAX_SALARY_STEP = 8;

/* eslint-disable no-multi-spaces */
const TRANCHE_1 = [
  [13530, 13633, 13748, 13862, 13979, 14095, 14213, 14331],
  [14372, 14482, 14593, 14706, 14818, 14931, 15047, 15161],
  [15265, 15384, 15501, 15621, 15741, 15861, 15984, 16105],
  [16209, 16334, 16460, 16586, 16714, 16841, 16971, 17101],
  [17205, 17338, 17471, 17605, 17739, 17877, 18014, 18151],
  [18255, 18396, 18537, 18680, 18824, 18968, 19114, 19261],
  [19365, 19514, 19663, 19815, 19966, 20120, 20274, 20430],
  [20534, 20720, 20908, 21096, 21287, 21479, 21674, 21870],
  [22219, 22404, 22591, 22780, 22971, 23162, 23356, 23551],
  [24381, 24585, 24790, 24998, 25207, 25417, 25630, 25844],
  [28512, 28796, 29085, 29377, 29673, 29974, 30278, 30587],
  [30705, 30989, 31277, 31568, 31863, 32162, 32464, 32770],
  [32870, 33183, 33499, 33819, 34144, 34472, 34804, 35141],
  [35434, 35794, 36158, 36528, 36900, 37278, 37662, 38049],
  [38413, 38810, 39212, 39619, 40030, 40446, 40868, 41296],
  [41616, 42052, 42494, 42941, 43394, 43852, 44317, 44786],
  [45138, 45619, 46105, 46597, 47095, 47599, 48109, 48626],
  [49015, 49542, 50077, 50617, 51166, 51721, 52282, 52851],
  [53873, 54649, 55437, 56237, 57051, 57878, 58719, 59573],
  [60157, 61032, 61922, 62827, 63747, 64669, 65599, 66532],
  [67005, 67992, 68996, 70016, 71054, 72107, 73143, 74231],
  [74836, 75952, 77086, 78238, 79409, 80562, 81771, 82999],
  [83659, 84918, 86199, 87507, 88936, 90387, 91862, 93299],
  [94132, 95668, 97230, 98817, 100430, 102069, 103685, 105378],
  [107208, 108958, 110736, 112543, 114381, 116247, 118145, 120073],
  [121146, 123122, 125132, 127174, 129250, 131359, 133503, 135682],
  [136893, 139128, 141399, 143638, 145983, 148080, 150498, 152954],
  [154320, 156838, 159398, 161845, 164485, 167171, 169654, 172423],
  [173962, 176802, 179688, 182621, 185601, 188267, 191340, 194463],
  [196199, 199401, 202558, 205765, 209022, 212434, 215796, 219319],
  [285813, 291395, 297086, 302741, 308504, 314468, 320516, 326681],
  [339921, 346777, 353769, 360727, 368002, 375424, 382996, 390719],
  [428994, 441863]
];

const TRANCHE_2 = [
  [14061, 14164, 14278, 14393, 14509, 14626, 14743, 14862],
  [14925, 15035, 15146, 15258, 15371, 15484, 15599, 15714],
  [15852, 15971, 16088, 16208, 16329, 16448, 16571, 16693],
  [16833, 16958, 17084, 17209, 17337, 17464, 17594, 17724],
  [17866, 18000, 18133, 18267, 18401, 18538, 18676, 18813],
  [18957, 19098, 19239, 19383, 19526, 19670, 19816, 19963],
  [20110, 20258, 20408, 20560, 20711, 20865, 21019, 21175],
  [21448, 21642, 21839, 22035, 22234, 22435, 22638, 22843],
  [23226, 23411, 23599, 23788, 23978, 24170, 24364, 24558],
  [25586, 25790, 25996, 26203, 26412, 26623, 26835, 27050],
  [30024, 30308, 30597, 30889, 31185, 31486, 31790, 32099],
  [32245, 32529, 32817, 33108, 33403, 33702, 34004, 34310],
  [34421, 34733, 35049, 35369, 35694, 36022, 36354, 36691],
  [37024, 37384, 37749, 38118, 38491, 38869, 39252, 39640],
  [40208, 40604, 41006, 41413, 41824, 42241, 42662, 43090],
  [43560, 43996, 44438, 44885, 45338, 45796, 46261, 46730],
  [47247, 47727, 48213, 48705, 49203, 49708, 50218, 50735],
  [51304, 51832, 52367, 52907, 53456, 54010, 54572, 55140],
  [56390, 57165, 57953, 58753, 59567, 60394, 61235, 62089],
  [62967, 63842, 64732, 65637, 66557, 67479, 68409, 69342],
  [70013, 71000, 72004, 73024, 74061, 75115, 76151, 77239],
  [78162, 79277, 80411, 81564, 82735, 83887, 85096, 86324],
  [87315, 88574, 89855, 91163, 92592, 94043, 95518, 96955],
  [98185, 99721, 101283, 102871, 104483, 106123, 107739, 109431],
  [111727, 113476, 115254, 117062, 118899, 120766, 122664, 124591],
  [126252, 128228, 130238, 132280, 134356, 136465, 138608, 140788],
  [142663, 144897, 147169, 149407, 151752, 153850, 156267, 158723],
  [160469, 162988, 165548, 167994, 170634, 173320, 175803, 178572],
  [180492, 183332, 186218, 189151, 192131, 194797, 197870, 200993],
  [203200, 206401, 209558, 212766, 216022, 219434, 222797, 226319],
  [293191, 298773, 304464, 310119, 315883, 321846, 327895, 334059],
  [347888, 354743, 361736, 368694, 375969, 383391, 390963, 398686],
  [438844, 451713]
];

const TRANCHE_3 = [
  [14634, 14730, 14849, 14968, 15089, 15211, 15333, 15456],
  [15522, 15636, 15752, 15869, 15986, 16103, 16223, 16342],
  [16486, 16610, 16732, 16856, 16982, 17106, 17234, 17360],
  [17506, 17636, 17767, 17898, 18031, 18163, 18298, 18433],
  [18581, 18720, 18858, 18998, 19137, 19280, 19423, 19565],
  [19716, 19862, 20009, 20158, 20307, 20456, 20609, 20761],
  [20914, 21069, 21224, 21382, 21539, 21699, 21859, 22022],
  [22423, 22627, 22832, 23038, 23246, 23456, 23668, 23883],
  [24329, 24523, 24720, 24917, 25117, 25318, 25521, 25725],
  [26917, 27131, 27347, 27565, 27786, 28007, 28230, 28456],
  [31705, 31820, 32109, 32401, 32697, 32998, 33302, 33611],
  [33947, 34069, 34357, 34648, 34943, 35242, 35544, 35850],
  [36125, 36283, 36599, 36919, 37244, 37572, 37904, 38241],
  [38764, 39141, 39523, 39910, 40300, 40696, 41097, 41503],
  [42178, 42594, 43015, 43442, 43874, 44310, 44753, 45202],
  [45694, 46152, 46615, 47084, 47559, 48040, 48528, 49020],
  [49562, 50066, 50576, 51092, 51614, 52144, 52678, 53221],
  [53818, 54371, 54933, 55499, 56075, 56657, 57246, 57842],
  [59153, 59966, 60793, 61632, 62486, 63353, 64236, 65132],
  [66052, 66970, 67904, 68853, 69818, 70772, 71727, 72671],
  [73303, 74337, 75388, 76456, 77542, 78645, 79692, 80831],
  [81796, 82963, 84151, 85356, 86582, 87746, 89011, 90295],
  [91306, 92622, 93962, 95330, 96823, 98341, 99883, 101318],
  [102603, 104209, 105841, 107500, 109185, 110898, 112533, 114301],
  [116643, 118469, 120326, 122212, 124131, 126079, 128061, 130073],
  [131807, 133870, 135968, 138100, 140268, 142469, 144707, 146983],
  [148940, 151273, 153644, 155906, 158353, 160235, 162752, 165310],
  [167129, 169752, 172418, 174797, 177545, 180339, 182660, 185537],
  [187531, 190482, 193480, 196528, 199624, 202005, 205191, 208430],
  [210718, 214038, 217207, 220425, 223691, 227224, 230595, 234240],
  [300961, 306691, 312532, 318182, 323938, 329989, 336092, 342310],
  [356237, 363257, 370418, 377359, 384805, 392400, 400150, 408055],
  [449157, 462329]
];

const TRANCHE_4 = [
  [15208, 15304, 15423, 15542, 15663, 15784, 15906, 16030],
  [16118, 16233, 16349, 16466, 16582, 16700, 16820, 16939],
  [17120, 17244, 17366, 17490, 17616, 17740, 17868, 17994],
  [18180, 18309, 18440, 18571, 18704, 18836, 18971, 19106],
  [19296, 19434, 19573, 19712, 19852, 19994, 20137, 20280],
  [20474, 20620, 20767, 20916, 21065, 21215, 21367, 21520],
  [21872, 22034, 22196, 22362, 22526, 22693, 22860, 23030],
  [23399, 23603, 23808, 24014, 24221, 24432, 24644, 24859],
  [25433, 25627, 25823, 26021, 26220, 26421, 26624, 26828],
  [28247, 28462, 28678, 28896, 29116, 29337, 29561, 29787],
  [33387, 33501, 33790, 34082, 34378, 34679, 34983, 35292],
  [35650, 35771, 36059, 36350, 36645, 36944, 37246, 37552],
  [37828, 37987, 38303, 38623, 38948, 39276, 39608, 39945],
  [40505, 40882, 41263, 41650, 42040, 42436, 42837, 43243],
  [44148, 44564, 44985, 45412, 45844, 46281, 46723, 47172],
  [47829, 48286, 48750, 49219, 49694, 50175, 50662, 51154],
  [51877, 52381, 52891, 53407, 53929, 54459, 54993, 55536],
  [56332, 56885, 57447, 58013, 58589, 59171, 59760, 60356],
  [61916, 62729, 63556, 64395, 65249, 66116, 66999, 67895],
  [69138, 70056, 70990, 71938, 72903, 73857, 74813, 75756],
  [76594, 77628, 78679, 79747, 80833, 81936, 82982, 84121],
  [85431, 86598, 87785, 88991, 90216, 91380, 92645, 93930],
  [95296, 96612, 97952, 99320, 100814, 102331, 103873, 105308],
  [107022, 108627, 110260, 111918, 113603, 115317, 116952, 118719],
  [121559, 123385, 125242, 127128, 129047, 130995, 132977, 134989],
  [137362, 139425, 141523, 143655, 145823, 148024, 150262, 152538],
  [155217, 157550, 159921, 162184, 164630, 166512, 169030, 171587],
  [173788, 176411, 179077, 181457, 184205, 186999, 189319, 192196],
  [194570, 197521, 200519, 203567, 206663, 209044, 212230, 215469],
  [218237, 221556, 224726, 227943, 231209, 234743, 238113, 241758],
  [308730, 314460, 320302, 325952, 331707, 337758, 343862, 350080],
  [364586, 371607, 378767, 385708, 393154, 400750, 408500, 416404],
  [459469, 472641]
];
/* eslint-enable no-multi-spaces */

export const SALARY_TRANCHES = [
  {
    tranche: 1,
    label: "First Tranche",
    effectiveDate: "2024-01-01",
    legalBasis: "EO No. 64, s. 2024 / DBM NBC No. 594",
    rates: TRANCHE_1
  },
  {
    tranche: 2,
    label: "Second Tranche",
    effectiveDate: "2025-01-01",
    legalBasis: "EO No. 64, s. 2024 / DBM NBC No. 597",
    rates: TRANCHE_2
  },
  {
    tranche: 3,
    label: "Third Tranche",
    effectiveDate: "2026-01-01",
    legalBasis: "EO No. 64, s. 2024 / DBM NBC No. 601",
    rates: TRANCHE_3
  },
  {
    tranche: 4,
    label: "Fourth Tranche",
    effectiveDate: "2027-01-01",
    legalBasis: "EO No. 64, s. 2024",
    rates: TRANCHE_4
  }
];

/** EO 64 Sec. 4 — percentage of the schedule LGUs may pay, by income class. */
export const LGU_RATE_PRESETS = [
  { id: "full", label: "Full adoption / National Government", rate: 100 },
  { id: "city-1", label: "Special or 1st class city / province", rate: 100 },
  { id: "city-2", label: "2nd class city / province", rate: 95 },
  { id: "city-3", label: "3rd class city / province", rate: 90 },
  { id: "city-4", label: "4th class city / province", rate: 85 },
  { id: "city-5", label: "5th class city / province", rate: 80 },
  { id: "city-6", label: "6th class city / province", rate: 75 },
  { id: "mun-1", label: "1st class municipality", rate: 90 },
  { id: "mun-2", label: "2nd class municipality", rate: 85 },
  { id: "mun-3", label: "3rd class municipality", rate: 80 },
  { id: "mun-4", label: "4th class municipality", rate: 75 },
  { id: "mun-5", label: "5th class municipality", rate: 70 },
  { id: "mun-6", label: "6th class municipality", rate: 65 }
];

export const DEFAULT_SALARY_SCHEDULE_SETTINGS = Object.freeze({
  /** "auto" picks the tranche in effect on the pay-period date, or a fixed 1–4. */
  tranche: "auto",
  /** Percentage of the schedule actually paid (EO 64 Sec. 4), 1–100. */
  adoptionRate: 100
});

export const getStepCount = (grade) => (Number(grade) === MAX_SALARY_GRADE ? 2 : MAX_SALARY_STEP);

/** Parses "11", 11, "SG-11", "SG 11" or "sg11" into an integer grade, or null. */
export const parseSalaryGrade = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const match = String(value).trim().match(/^(?:SG[\s-]*)?(\d{1,2})$/i);
  if (!match) return null;
  const grade = Number(match[1]);
  return grade >= MIN_SALARY_GRADE && grade <= MAX_SALARY_GRADE ? grade : null;
};

export const parseSalaryStep = (value, grade) => {
  if (value === null || value === undefined || value === "") return null;
  const step = Number(value);
  if (!Number.isInteger(step) || step < MIN_SALARY_STEP) return null;
  const maxStep = grade ? getStepCount(grade) : MAX_SALARY_STEP;
  return step <= maxStep ? step : null;
};

export const formatSalaryGrade = (grade, step) => {
  const parsedGrade = parseSalaryGrade(grade);
  if (!parsedGrade) return null;
  return step ? `SG-${parsedGrade} Step ${step}` : `SG-${parsedGrade}`;
};

const toIsoDate = (value) => {
  if (!value) return new Date().toISOString().slice(0, 10);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : new Date().toISOString().slice(0, 10);
};

/** The tranche in effect on the given date (YYYY-MM-DD or Date); defaults to today. */
export const getTrancheForDate = (date) => {
  const isoDate = toIsoDate(date);
  let selected = SALARY_TRANCHES[0];
  for (const tranche of SALARY_TRANCHES) {
    if (tranche.effectiveDate <= isoDate) selected = tranche;
  }
  return selected;
};

export const getTranche = (trancheNumber) =>
  SALARY_TRANCHES.find((tranche) => tranche.tranche === Number(trancheNumber)) || null;

export const normalizeScheduleSettings = (raw = {}) => {
  const trancheValue = String(raw?.tranche ?? DEFAULT_SALARY_SCHEDULE_SETTINGS.tranche).trim().toLowerCase();
  const tranche = trancheValue === "auto" || !getTranche(trancheValue) ? "auto" : Number(trancheValue);
  const rate = Number(raw?.adoptionRate);
  const adoptionRate = Number.isFinite(rate) && rate > 0 && rate <= 100
    ? Math.round(rate * 100) / 100
    : DEFAULT_SALARY_SCHEDULE_SETTINGS.adoptionRate;
  return { tranche, adoptionRate };
};

/** Resolves which tranche applies given the settings and an optional date. */
export const resolveTranche = (settings = {}, date) => {
  const normalized = normalizeScheduleSettings(settings);
  return normalized.tranche === "auto" ? getTrancheForDate(date) : getTranche(normalized.tranche);
};

/** Official (100%) monthly rate for a grade/step in a tranche, or null if invalid. */
export const getOfficialMonthlyRate = (grade, step, trancheNumber) => {
  const parsedGrade = parseSalaryGrade(grade);
  const parsedStep = parseSalaryStep(step, parsedGrade);
  const tranche = getTranche(trancheNumber);
  if (!parsedGrade || !parsedStep || !tranche) return null;
  return tranche.rates[parsedGrade - 1]?.[parsedStep - 1] ?? null;
};

/** Applies the LGU adoption percentage, rounded to the nearest peso. */
export const applyAdoptionRate = (amount, adoptionRate = 100) => {
  if (!Number.isFinite(Number(amount))) return null;
  const rate = Number(adoptionRate);
  if (!Number.isFinite(rate) || rate >= 100) return Number(amount);
  return Math.round((Number(amount) * rate) / 100);
};

/**
 * Looks up the monthly salary for an employee's grade/step.
 * Returns null when the grade/step is not assigned or invalid.
 */
export const lookupMonthlySalary = ({ grade, step, date, settings } = {}) => {
  const normalized = normalizeScheduleSettings(settings);
  const tranche = resolveTranche(normalized, date);
  const parsedGrade = parseSalaryGrade(grade);
  const parsedStep = parseSalaryStep(step, parsedGrade);
  if (!parsedGrade || !parsedStep || !tranche) return null;

  const officialRate = getOfficialMonthlyRate(parsedGrade, parsedStep, tranche.tranche);
  if (officialRate === null) return null;

  const monthlySalary = applyAdoptionRate(officialRate, normalized.adoptionRate);
  return {
    salaryGrade: parsedGrade,
    salaryStep: parsedStep,
    label: formatSalaryGrade(parsedGrade, parsedStep),
    tranche: tranche.tranche,
    trancheLabel: tranche.label,
    effectiveDate: tranche.effectiveDate,
    officialRate,
    adoptionRate: normalized.adoptionRate,
    monthlySalary,
    dailyRate: Math.round((monthlySalary / 22) * 100) / 100
  };
};

/** The full schedule (all grades/steps) with the adoption rate applied. */
export const buildScheduleTable = ({ settings, date, tranche: trancheOverride } = {}) => {
  const normalized = normalizeScheduleSettings(settings);
  const tranche = trancheOverride ? getTranche(trancheOverride) : resolveTranche(normalized, date);
  if (!tranche) return null;

  return {
    tranche: tranche.tranche,
    label: tranche.label,
    effectiveDate: tranche.effectiveDate,
    legalBasis: tranche.legalBasis,
    adoptionRate: normalized.adoptionRate,
    grades: tranche.rates.map((row, index) => ({
      salaryGrade: index + 1,
      steps: row.map((officialRate, stepIndex) => ({
        step: stepIndex + 1,
        officialRate,
        monthlySalary: applyAdoptionRate(officialRate, normalized.adoptionRate)
      }))
    }))
  };
};
