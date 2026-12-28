// Debug flag - set to false to disable debug output
const DEBUG = true;

// Buff points awarded per unit of each resource (CSV speedup columns are in days).
const BUFF_POINTS_PER_SPEEDUP_DAY = 43200;
const TRUEGOLD_PIECE_POINTS = 2000;
const TEMPERED_TRUEGOLD_POINTS = 30000;
const TRUEGOLD_DUST_POINTS = 1000;

// CSV column header template copied by the "Copy CSV Header" button (Time Slot Start/End UTC are historical-only and omitted).
/** @type {Array<string>} */
const CSV_HEADER_TEMPLATE = [
    'Player',
    'Alliance',
    'General Speedups',
    'General Used For',
    'Soldier Training',
    'Construction',
    'TrueGold Pieces',
    'Tempered TrueGold',
    'Research',
    'TrueGold Dust',
    'All Times'
];

/**
 * @typedef {Object} AllianceRecord
 * @property {string} id - Sequential immutable alliance ID.
 * @property {string} name - Alliance display name.
 */

/**
 * @typedef {Object} PlayerObject
 * @property {string} id - Sequential immutable player ID.
 * @property {string} player - Player's name.
 * @property {string} allianceId - Alliance ID reference.
 * @property {number} [generalSpeedups] - Number of general speedups (raw, converted to number).
 * @property {string} [generalUsedFor] - Comma-separated categories for general speedups.
 * @property {number} soldierTraining - Base soldier training speedups (raw, converted to number).
 * @property {number} construction - Base construction speedups (raw, converted to number).
 * @property {number} research - Base research speedups (raw, converted to number).
 * @property {number} truegoldPieces - Number of TrueGold pieces (converted to number).
 * @property {number} temperedTrueGold - Number of Tempered TrueGold items (converted to number, default 0).
 * @property {number} trueGoldDust - Number of TrueGold Dust items (converted to number, default 0).
 * @property {string} timeSlotStartUtc - Overall start time in HH:MM.
 * @property {string} timeSlotEndUtc - Overall end time in HH:MM.
 * @property {string} [allTimes] - Available time ranges string.
 * @property {Array<TimeRange>} availableTimeRanges - Parsed available time ranges.
 */

/**
 * @typedef {Object} TimeRange
 * @property {string} start - Start time in HH:MM format.
 * @property {string} end - End time in HH:MM format.
 */

/**
 * @typedef {Object} Appointment
 * @property {string} start - Slot start time in HH:MM.
 * @property {string} end - Slot end time in HH:MM.
 * @property {string} playerId - ID of the assigned player.
 * @property {string|number} speedups - Speedup info (string for ministers, number for advisors).
 * @property {number} truegold - TrueGold pieces.
 * @property {number} temperedTrueGold - Tempered TrueGold count.
 * @property {number} trueGoldDust - TrueGold Dust count.
 */

/**
 * @typedef {Object} PlayerAssignments
 * @property {Object<string, {ministerAssigned: boolean, advisorAssigned: boolean}>} - Legacy map keyed by alliance/player.
 */

/**
 * @typedef {Object} Assignments
 * @property {Object<number, {ministers: Array<Appointment>, advisors: Array<Appointment>}>} - Keys are day numbers (1,2,4,5), values are role-specific appointment arrays.
 */

/**
 * @typedef {Object} WaitingPlayer
 * @property {string} playerId - ID of the waiting player.
 * @property {{soldier: number, construction: number, research: number}} speedups - Post-distribution speedups.
 * @property {number} truegold - TrueGold pieces.
 * @property {number} temperedTrueGold - Tempered TrueGold count.
 * @property {number} trueGoldDust - TrueGold Dust count.
 * @property {string} timeSlots - Comma-separated time ranges or 'No available ranges'.
 */

/**
 * @typedef {Object} SchedulerData
 * @property {number} schemaVersion - Persisted data schema version.
 * @property {Object<string, AllianceRecord>} alliances - Alliance table keyed by alliance ID.
 * @property {Object<string, PlayerObject>} players - Canonical raw player table keyed by player ID.
 * @property {number} nextAllianceId - Next sequential alliance ID counter.
 * @property {number} nextPlayerId - Next sequential player ID counter.
 * @property {Array<PlayerObject>} processedPlayers - Derived in-memory processed players (never persisted).
 * @property {Assignments} assignments - The generated schedule assignments.
 * @property {Object<number, Array<WaitingPlayer>>} waitingLists - Waiting list per day (keys: 1, 2, 4, 5).
 * @property {Array<string>} filteredOutPlayerIds - IDs of players filtered out due to insufficient speedup days.
 * @property {Object<number, {ministers: Array<Appointment>, advisors: Array<Appointment>}>} [playerAssignments] - Legacy tracking map.
 * @property {number} minDays - The minimum speedup days threshold used for processing.
 * @property {number} creationTimeMS - Creation timestamp in epoch milliseconds.
 * @property {number} lastModifiedTimeMS - Last modification timestamp in epoch milliseconds.
 * @property {number} constructionKingDay - The day construction speedups are king-prioritized (default 1).
 * @property {number} researchKingDay - The day research speedups are king-prioritized (default 2).
 * @property {boolean} generateDay4Ministers - Whether to generate Day 4 Chief Minister spillover appointments (default true).
 * @property {boolean} generateDay5Assignment - Whether to generate Day 5 spillover assignments (default true).
 * @property {Array<string>} errors - Array of error messages for user display.
 */

const DATA_SCHEMA_VERSION = 2;

/**
 * Global object to hold all application data.
 * @type {SchedulerData}
 */
const schedulerData = {
    schemaVersion: DATA_SCHEMA_VERSION,
    alliances: {},
    players: {},
    nextAllianceId: 1,
    nextPlayerId: 1,
    processedPlayers: [],
    assignments: { 1: {ministers: [], advisors: []}, 2: {ministers: [], advisors: []}, 3: {ministers: [], advisors: []}, 4: {ministers: [], advisors: []}, 5: {ministers: [], advisors: []} },
    waitingLists: { 1: [], 2: [], 4: [], 5: [] },
    filteredOutPlayerIds: [],
    errors: [],
    constructionAssignments: {},
    researchAssignments: {},
    trainingAssignments: {},
    minDays: 10,
    creationTimeMS: 0,
    lastModifiedTimeMS: 0,
    constructionKingDay: 1,
    researchKingDay: 2,
    generateDay4Ministers: true,
    generateDay5Assignment: true,
    currentDay: 0
};

/**
 * Adds an error message to the schedulerData.errors array.
 * @param {string} errorMessage - The error message to add.
 */
function addError(errorMessage) {
    if (!schedulerData.errors) {
        schedulerData.errors = [];
    }
    schedulerData.errors.push(errorMessage);
}

/**
 * Clears all errors from schedulerData.errors array.
 * Should be called on fresh CSV import only.
 */
function clearErrors() {
    schedulerData.errors = [];
}

/* Player and Alliance Table Helpers */

/**
 * Gets an alliance record by ID.
 * @param {string} allianceId - Alliance ID.
 * @returns {AllianceRecord|null} Alliance record or null.
 */
function getAllianceRecord(allianceId) {
    if (!allianceId) return null;
    return schedulerData.alliances[allianceId] || null;
}

/**
 * Gets a canonical player record by ID.
 * @param {string} playerId - Player ID.
 * @returns {PlayerObject|null} Player record or null.
 */
function getPlayerRecord(playerId) {
    if (!playerId) return null;
    return schedulerData.players[playerId] || null;
}

/**
 * Gets an alliance name by ID.
 * @param {string} allianceId - Alliance ID.
 * @returns {string} Alliance name, or 'Unknown' if the record is missing.
 */
function getAllianceName(allianceId) {
    const alliance = getAllianceRecord(allianceId);
    return alliance ? alliance.name : 'Unknown';
}

/**
 * Gets an alliance control label, showing a placeholder for an empty legacy name.
 * @param {string} allianceId - Alliance ID.
 * @returns {string} Display label for controls.
 */
function getFormattedAllianceLabel(allianceId) {
    const allianceName = getAllianceName(allianceId);
    return allianceName === '' ? '(No Alliance)' : allianceName;
}

/**
 * Gets a player name by ID from the canonical table.
 * @param {string} playerId - Player ID.
 * @returns {string} Player name, or 'Unknown' if the record is missing.
 */
function getPlayerName(playerId) {
    const player = getPlayerRecord(playerId);
    return player ? player.player : 'Unknown';
}

/**
 * Formats a player reference as [Alliance]Player using canonical tables.
 * @param {string} playerId - Player ID.
 * @returns {string} Display string for the player.
 */
function getPlayerDisplayName(playerId) {
    const player = getPlayerRecord(playerId);
    if (!player) return '[Unknown]Unknown';
    return `[${getAllianceName(player.allianceId)}]${player.player}`;
}

/**
 * Formats an appointment line using the appointment's current player name and alliance.
 * @param {Appointment} appointment - Appointment object with playerId.
 * @returns {string} Formatted line like "12:00 [Alliance]Player".
 */
function formatAppointmentLine(appointment) {
    return `${appointment.start} ${getPlayerDisplayName(appointment.playerId)}`;
}

/**
 * Returns all canonical player records in creation order.
 * @returns {Array<PlayerObject>} Array of canonical player records.
 */
function getAllPlayers() {
    return Object.values(schedulerData.players).sort((a, b) => Number(a.id) - Number(b.id));
}

/**
 * Returns all alliances sorted by name.
 * @returns {Array<AllianceRecord>} Array of alliance records.
 */
function getAllianceList() {
    return Object.values(schedulerData.alliances).sort((a, b) => {
        const nameCompare = (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
        return nameCompare !== 0 ? nameCompare : Number(a.id) - Number(b.id);
    });
}

/**
 * Gets a processed working player by ID.
 * @param {string} playerId - Player ID.
 * @returns {PlayerObject|null} Processed player or null.
 */
function getProcessedPlayerById(playerId) {
    if (!playerId) return null;
    return schedulerData.processedPlayers.find(player => player.id === playerId) || null;
}

/**
 * Builds processed player working copies from the canonical raw player table.
 * @returns {Array<PlayerObject>} Processed player copies with general speedups allocated.
 */
function buildProcessedPlayers() {
    return getAllPlayers().map(rawPlayer => {
        const processedPlayer = {
            ...rawPlayer,
            availableTimeRanges: (rawPlayer.availableTimeRanges || []).map(range => ({
                start: range.start,
                end: range.end
            }))
        };
        if (!processedPlayer[GENERAL_USED_FOR]) {
            processedPlayer[GENERAL_USED_FOR] = '';
        }
        allocateGeneralSpeedups(processedPlayer);
        return processedPlayer;
    });
}

/**
 * Rebuilds the derived processedPlayers cache from canonical player records.
 * @returns {void}
 */
function refreshProcessedPlayers() {
    schedulerData.processedPlayers = buildProcessedPlayers();
}

/**
 * Finds an alliance ID by exact trimmed name.
 * @param {string} name - Alliance name.
 * @returns {string|null} Alliance ID or null.
 */
function findAllianceIdByName(name) {
    const normalizedName = (name || '').trim();
    const alliance = Object.values(schedulerData.alliances).find(record => (record.name || '').trim() === normalizedName);
    return alliance ? alliance.id : null;
}

/**
 * Creates and stores a new alliance record with the next sequential ID.
 * @param {string} name - Alliance name.
 * @returns {string} New alliance ID.
 */
function createAllianceRecord(name) {
    const allianceId = String(schedulerData.nextAllianceId);
    schedulerData.nextAllianceId += 1;
    schedulerData.alliances[allianceId] = { id: allianceId, name: (name || '').trim() };
    return allianceId;
}

/**
 * Finds an alliance by name or creates it when missing.
 * @param {string} name - Alliance name.
 * @returns {string} Alliance ID.
 */
function getOrCreateAllianceId(name) {
    const existingId = findAllianceIdByName(name);
    return existingId || createAllianceRecord(name);
}

/**
 * Builds a canonical raw player record with a specific ID and alliance ID.
 * @param {string} playerId - Player ID to assign.
 * @param {string} allianceId - Alliance ID reference.
 * @param {Object} rawFields - Player fields using CSV normalized keys.
 * @returns {PlayerObject} Canonical player record.
 */
function buildCanonicalPlayerRecord(playerId, allianceId, rawFields) {
    return {
        id: playerId,
        [PLAYER]: (rawFields[PLAYER] || '').trim(),
        allianceId: allianceId,
        [GENERAL_SPEEDUPS]: rawFields[GENERAL_SPEEDUPS] || 0,
        [GENERAL_USED_FOR]: rawFields[GENERAL_USED_FOR] || '',
        [SOLDIER_TRAINING]: rawFields[SOLDIER_TRAINING] || 0,
        [CONSTRUCTION]: rawFields[CONSTRUCTION] || 0,
        [RESEARCH]: rawFields[RESEARCH] || 0,
        [TRUEGOLD_PIECES]: rawFields[TRUEGOLD_PIECES] || 0,
        [TEMPERED_TRUEGOLD]: rawFields[TEMPERED_TRUEGOLD] || 0,
        [TRUEGOLD_DUST]: rawFields[TRUEGOLD_DUST] || 0,
        [TIME_SLOT_START_UTC]: rawFields[TIME_SLOT_START_UTC] || '00:00',
        [TIME_SLOT_END_UTC]: rawFields[TIME_SLOT_END_UTC] || '23:59',
        [ALL_TIMES]: rawFields[ALL_TIMES] || '',
        availableTimeRanges: rawFields.availableTimeRanges || []
    };
}

/**
 * Creates and stores a canonical raw player record with the next sequential ID.
 * @param {Object} rawFields - Player fields using CSV normalized keys.
 * @param {string} allianceId - Alliance ID reference.
 * @returns {PlayerObject} New player record.
 */
function createPlayerRecord(rawFields, allianceId) {
    const playerId = String(schedulerData.nextPlayerId);
    schedulerData.nextPlayerId += 1;
    return buildCanonicalPlayerRecord(playerId, allianceId, rawFields);
}

/**
 * Inserts a canonical player record into the player table.
 * @param {PlayerObject} playerRecord - Player record with an ID.
 * @returns {void}
 */
function insertPlayerRecord(playerRecord) {
    schedulerData.players[playerRecord.id] = playerRecord;
}

/**
 * Updates a canonical player record while preserving its ID.
 * @param {string} playerId - Player ID.
 * @param {Object} rawFields - Updated fields using CSV normalized keys.
 * @param {string} allianceId - Alliance ID reference.
 * @returns {PlayerObject|null} Updated player record or null.
 */
function updatePlayerRecord(playerId, rawFields, allianceId) {
    const player = getPlayerRecord(playerId);
    if (!player) return null;
    player[PLAYER] = (rawFields[PLAYER] || '').trim();
    player.allianceId = allianceId;
    player[GENERAL_SPEEDUPS] = rawFields[GENERAL_SPEEDUPS] || 0;
    player[GENERAL_USED_FOR] = rawFields[GENERAL_USED_FOR] || '';
    player[SOLDIER_TRAINING] = rawFields[SOLDIER_TRAINING] || 0;
    player[CONSTRUCTION] = rawFields[CONSTRUCTION] || 0;
    player[RESEARCH] = rawFields[RESEARCH] || 0;
    player[TRUEGOLD_PIECES] = rawFields[TRUEGOLD_PIECES] || 0;
    player[TEMPERED_TRUEGOLD] = rawFields[TEMPERED_TRUEGOLD] || 0;
    player[TRUEGOLD_DUST] = rawFields[TRUEGOLD_DUST] || 0;
    player[TIME_SLOT_START_UTC] = rawFields[TIME_SLOT_START_UTC] || '00:00';
    player[TIME_SLOT_END_UTC] = rawFields[TIME_SLOT_END_UTC] || '23:59';
    player[ALL_TIMES] = rawFields[ALL_TIMES] || '';
    player.availableTimeRanges = rawFields.availableTimeRanges || [];
    return player;
}

/**
 * Renames a player in the canonical table.
 * @param {string} playerId - Player ID.
 * @param {string} newName - New trimmed player name.
 * @returns {boolean} True if the player was found and renamed.
 */
function renamePlayerRecord(playerId, newName) {
    const player = getPlayerRecord(playerId);
    if (!player) return false;
    player[PLAYER] = newName;
    return true;
}

/**
 * Renames an alliance in the canonical table.
 * @param {string} allianceId - Alliance ID.
 * @param {string} newName - New trimmed alliance name.
 * @returns {boolean} True if the alliance was found and renamed.
 */
function renameAllianceRecord(allianceId, newName) {
    const alliance = getAllianceRecord(allianceId);
    if (!alliance) return false;
    alliance.name = newName;
    return true;
}

/**
 * Finds another player with the same alliance and name.
 * @param {string} allianceId - Target alliance ID.
 * @param {string} playerName - Target player name.
 * @param {string} [excludePlayerId] - Player ID to exclude from the search.
 * @returns {PlayerObject|null} Duplicate player record or null.
 */
function findDuplicatePlayer(allianceId, playerName, excludePlayerId) {
    const normalizedName = (playerName || '').trim();
    return getAllPlayers().find(player => (
        player.id !== excludePlayerId &&
        player.allianceId === allianceId &&
        (player.player || '').trim() === normalizedName
    )) || null;
}

/**
 * Finds another alliance with the same trimmed name.
 * @param {string} allianceName - Target alliance name.
 * @param {string} [excludeAllianceId] - Alliance ID to exclude from the search.
 * @returns {AllianceRecord|null} Duplicate alliance record or null.
 */
function findDuplicateAlliance(allianceName, excludeAllianceId) {
    const normalizedName = (allianceName || '').trim();
    return getAllianceList().find(alliance => (
        alliance.id !== excludeAllianceId &&
        (alliance.name || '').trim() === normalizedName
    )) || null;
}

/**
 * Removes every schedule/waiting/filtered/tracking reference to a player ID.
 * @param {string} playerId - Player ID to purge.
 * @returns {void}
 */
function purgePlayerReferences(playerId) {
    [1, 2, 3, 4, 5].forEach(day => {
        if (!schedulerData.assignments[day]) return;
        schedulerData.assignments[day].ministers = schedulerData.assignments[day].ministers.filter(appointment => appointment.playerId !== playerId);
        schedulerData.assignments[day].advisors = schedulerData.assignments[day].advisors.filter(appointment => appointment.playerId !== playerId);
    });
    Object.keys(schedulerData.waitingLists).forEach(day => {
        schedulerData.waitingLists[day] = schedulerData.waitingLists[day].filter(waitingPlayer => waitingPlayer.playerId !== playerId);
    });
    schedulerData.filteredOutPlayerIds = schedulerData.filteredOutPlayerIds.filter(id => id !== playerId);
    delete schedulerData.constructionAssignments[playerId];
    delete schedulerData.researchAssignments[playerId];
    delete schedulerData.trainingAssignments[playerId];
}

/**
 * Deletes a player record and purges all references to it.
 * @param {string} playerId - Player ID to delete.
 * @returns {boolean} True if the player existed.
 */
function deletePlayerRecord(playerId) {
    if (!getPlayerRecord(playerId)) return false;
    delete schedulerData.players[playerId];
    purgePlayerReferences(playerId);
    return true;
}

/**
 * Updates the errorBox UI to display all current errors.
 * Deduplicates errors and formats with numbering.
 */
function updateErrorDisplay() {
    const errorBoxWrapper = document.getElementById('errorBoxWrapper');
    const dataErrors = schedulerData.errors || [];
    
    if (dataErrors.length === 0) {
        errorBoxWrapper.style.display = 'none';
        return;
    }
    
    const uniqueErrors = [...new Set(dataErrors)];
    const errorMessages = uniqueErrors.map((e, index) => `${index + 1}. ${e}`).join('\n');
    
    document.getElementById('errorBoxText').textContent = errorMessages;
    errorBoxWrapper.style.display = 'block';
}

// Constants for CSV field names are imported from parse.js

// Constants for categories in 'General Used For'
const CATEGORY_SOLDIER_TRAINING = 'soldier training';
const CATEGORY_CONSTRUCTION = 'construction';
const CATEGORY_RESEARCH = 'research';

/**
 * Calculates total available minutes from a player's time ranges.
 * @param {PlayerObject} player - The player object.
 * @returns {number} Total minutes available.
 */
function getTotalAvailableMinutes(player) {
    if (!player.availableTimeRanges || player.availableTimeRanges.length === 0) return 0;
    return player.availableTimeRanges.reduce((sum, range) => {
        let start = timeToMinutes(range.start);
        let end = timeToMinutes(range.end);
        if (end < start) end += 1440; // Handle overnight ranges crossing midnight
        return sum + (end - start);
    }, 0);
}

/**
 * Calculates the sum of all speedups (soldier training + construction + research).
 * @param {PlayerObject} player - The player object.
 * @returns {number} Sum of all speedups.
 */
function getAllSpeedupsSum(player) {
    return (player[SOLDIER_TRAINING] || 0) + (player[CONSTRUCTION] || 0) + (player[RESEARCH] || 0);
}

/**
 * Creates a waiting-list snapshot from a processed player working copy.
 * @param {PlayerObject} player - Processed player object.
 * @returns {WaitingPlayer} Waiting-player snapshot referencing the player ID.
 */
function createWaitingPlayerRecord(player) {
    return {
        playerId: player.id,
        speedups: {
            soldier: Math.round(player[SOLDIER_TRAINING]),
            construction: Math.round(player[CONSTRUCTION]),
            research: Math.round(player[RESEARCH])
        },
        truegold: Math.round(player[TRUEGOLD_PIECES]),
        temperedTrueGold: Math.round(player[TEMPERED_TRUEGOLD]) || 0,
        trueGoldDust: Math.round(player[TRUEGOLD_DUST]) || 0,
        timeSlots: (player.availableTimeRanges || []).length > 0
            ? player.availableTimeRanges.map(range => `${range.start}-${range.end}`).join(', ')
            : 'No available ranges'
    };
}

/**
 * Performs the first pass of greedy assignment for initial scheduling Round 1: Sorts players by shortest available time, then assigns to the first available fitting slot based on availability.
 * This function ONLY handles the assignment logic; day-specific updates (flags, appointments, taken sets) MUST be batched by the caller after calling.
 * 
 * Usage Instructions for Caller:
 * 1. Prepare unscheduled: Array of players to consider (e.g., players.slice()).
 * 2. Prepare assignedPlayerSlots: Empty array [] to accumulate {player, slot}.
 * 3. Prepare slots: Immutable array of slots to check (e.g., generateTimeSlots()).
 * 4. Call: assignFirstPass(unscheduled, slots, assignedPlayerSlots);
 * 5. After call: assignedPlayerSlots contains new assignments; unscheduled has removed assigned players (ready for Round 2 if using performDisplacement).
 *    Iterate over assignedPlayerSlots to update scheduler state (e.g., create Appointment objects with day/role fields, push to schedulerData.assignments[day][role], set flags like trainingAssignments[playerId] = true, add to taken sets).
 *    Do NOT perform these updates inside this function—batch them externally for specificity.
 * 
 * Mutation Notes: Mutates unscheduled (removes assigned players) and assignedPlayerSlots (adds assignments); relies on slot availability checks (no evaluator).
 * 
 * @param {Array<PlayerObject>} unscheduled - Mutable array of players to assign (will be sorted and have assigned players removed).
 * @param {Array<{start: string, end: string}>} slots - Immutable array of slot objects to check for availability.
 * @param {Array<{player: PlayerObject, slot: {start: string, end: string}}>} assignedPlayerSlots - Mutable accumulator array for new assignments as {player, slot}.
 */
function assignFirstPass(unscheduled, slots, assignedPlayerSlots) {
    // Sort unscheduled by shortest available time
    unscheduled.sort((a, b) => getTotalAvailableMinutes(a) - getTotalAvailableMinutes(b));
    
    // Assign greedily
    for (let i = 0; i < unscheduled.length; i++) {
        const candidate = unscheduled[i];
        const slot = slots.find(s => 
            !assignedPlayerSlots.some(ap => ap.slot.start === s.start) && 
            isSlotAvailable(candidate, s.start, s.end)
        );
        if (slot) {
            assignedPlayerSlots.push({ player: candidate, slot });
            unscheduled.splice(i, 1);
            i--; // Adjust index after removal
        }
    }
}

/**
 * Performs displacement optimization for scheduling Round 2 (generic for any role/day).
 * This function only handles player swapping between unassigned and assigned lists; it does NOT update schedulerData flags, taken sets, appointment creation, or any other day/role-specific state.
 * It assumes the caller has already prepared assignedPlayerSlots from Round 1's greedy assignment.
 * 
 * Usage Instructions for Caller:
 * 1. Before calling: Prepare `assignedPlayerSlots` (Array<{player: PlayerObject, slot: {start: string, end: string}}>) from Round 1's assignment results.
 *    Generate slots via generateTimeSlots(), assign first available to eligible players via isSlotAvailable(), and push {player, slot} to the array.
 * 2. Prepare unscheduled (Array<PlayerObject>) from leftover players after Round 1.
 * 3. Call: performDisplacement(unscheduled, assignedPlayerSlots, evaluator); Note: evaluator is (player) => number (higher is better, e.g., (p) => p[CONSTRUCTION]).
 * 4. After returned displacements, iterate over final assignedPlayerSlots and final unscheduled to update scheduler state:
 *    - For each in assignedPlayerSlots: Create Appointment object with day/role-specific fields (e.g., speedups, truegold), push to schedulerData.assignments[day][role], update flags (e.g., schedulerData.constructionAssignments[playerId] = true), remove/update taken sets.
 *    - The caller is responsible for marking the player as assigned for this day (no auto-updates in this function).
 *    - Process displacements if needed (though they are reflected in the mutated lists).
 *    - Do NOT perform these updates inside this function; batch them externally for day/role specificity.
 * 
 * Note: Mutates unscheduled and assignedPlayerSlots in-place. Returns displacements for logging/inspection, but primary effect is list mutations.
 * 
 * @param {Array<PlayerObject>} unscheduled - Mutable array of unscheduled players (sorted and modified in-place: removes assigned candidates, adds back displaced ones).
 * @param {Array<{player: PlayerObject, slot: {start: string, end: string}}>} assignedPlayerSlots - Mutable array of currently assigned {player, slot} objects (modified: replaced displaced players with candidates in-place).
 * @param {Function} evaluator - Function to evaluate a player's value: (player) => number (higher values are better; used for sorting and displacement comparison).
 * @returns {Array<{candidate: PlayerObject, displaced: PlayerObject, slot: {start: string, end: string}}>} List of displacement actions performed (for caller inspection; mutations handle the list changes).
 */
function performDisplacement(unscheduled, assignedPlayerSlots, evaluator) {
    const displacements = [];
    let changed = true;
    while (changed && unscheduled.length > 0) {
        changed = false;
        
        // Sort unscheduled using evaluator (descending: higher value first)
        unscheduled.sort((a, b) => evaluator(b) - evaluator(a));
        
        for (let i = 0; i < unscheduled.length; i++) {
            const candidate = unscheduled[i];
            const candidateValue = evaluator(candidate);
            
            // Find the best displacement target (lowest value among assigned players available in their slot)
            let bestTargetIndex = -1;
            let minTargetValue = Infinity;
            
            for (let j = 0; j < assignedPlayerSlots.length; j++) {
                const assigned = assignedPlayerSlots[j];
                if (!isSlotAvailable(candidate, assigned.slot.start, assigned.slot.end)) continue;
                
                const targetValue = evaluator(assigned.player);
                if (targetValue < minTargetValue) {
                    minTargetValue = targetValue;
                    bestTargetIndex = j;
                }
            }
            
            if (bestTargetIndex === -1 || candidateValue <= minTargetValue) continue;
            
            // Perform displacement: swap players, record displacement
            const displacedPlayer = assignedPlayerSlots[bestTargetIndex].player;
            const displacedSlot = assignedPlayerSlots[bestTargetIndex].slot;
            
            // Update lists: remove displaced from assignedPlayerSlots, add candidate with same slot, remove candidate from unscheduled, add displaced to unscheduled
            assignedPlayerSlots[bestTargetIndex] = { player: candidate, slot: displacedSlot };
            unscheduled.splice(i, 1);
            unscheduled.push(displacedPlayer);
            
            displacements.push({ candidate, displaced: displacedPlayer, slot: displacedSlot });
            
            changed = true;
            break; // Re-sort for next iteration
        }
    }
    return displacements;
}

/**
 * Assigns initial ministers for a specific King/Queen day using a two-round process.
 * Round 1: Sort by shortest available time, assign to first available slot.
 * Round 2: Displace scheduled players with fewer relevant speedups if a waiting player has more.
 * @param {number} day - The day number (1 or 2).
 * @param {Array<PlayerObject>} players - Array of eligible players.
 * @param {string} speedupProp - Property name for relevant speedup (CONSTRUCTION or RESEARCH).
 * @param {string} assignmentFlag - Flag property in schedulerData (e.g., 'constructionAssignments').
 * @param {SchedulerData} schedulerData - Main data object.
 */
function assignInitialMinisters(day, players, speedupProp, assignmentFlag, schedulerData) {
    // Round 1: Greedy Assignment (using assignFirstPass)
    const unscheduled = players.slice(); // Copy to mutate
    const slots = generateTimeSlots();
    const assignedPlayerSlots = []; 
    
    // Check for pre-existing assignments (if any logic added assignments before this)
    // Filter unscheduled to remove already assigned (should be handled by caller passing eligible players, but safety check)
    // Actually, assignFirstPass handles sorting and assignment.
    // However, if players array contains already-assigned players (via other flags), we should filter them first?
    // The previous implementation checked `if (schedulerData[assignmentFlag][playerId]) continue`.
    // Let's filter unscheduled first.
    for (let i = unscheduled.length - 1; i >= 0; i--) {
        const p = unscheduled[i];
        if (schedulerData[assignmentFlag][p.id]) {
            unscheduled.splice(i, 1);
        }
    }

    assignFirstPass(unscheduled, slots, assignedPlayerSlots);

    // Round 2: Displacement
    const evaluator = speedupProp === CONSTRUCTION
        ? (p) => (p[CONSTRUCTION] * BUFF_POINTS_PER_SPEEDUP_DAY) + (p[TRUEGOLD_PIECES] * TRUEGOLD_PIECE_POINTS) + ((p[TEMPERED_TRUEGOLD] || 0) * TEMPERED_TRUEGOLD_POINTS)
        : (p) => (p[speedupProp] * BUFF_POINTS_PER_SPEEDUP_DAY) + ((p[TRUEGOLD_DUST] || 0) * TRUEGOLD_DUST_POINTS);
    performDisplacement(unscheduled, assignedPlayerSlots, evaluator);

    // Finalize Assignments
    const taken = new Set(schedulerData.assignments[day].ministers.map(a => a.start));
    
    assignedPlayerSlots.forEach(({ player, slot }) => {
         const appointment = {
            start: slot.start,
            end: slot.end,
            playerId: player.id,
            speedups: `${Math.round(player[speedupProp])}`,
            truegold: player[TRUEGOLD_PIECES],
            temperedTrueGold: player[TEMPERED_TRUEGOLD] || 0,
            trueGoldDust: player[TRUEGOLD_DUST] || 0,
            rawSpeedup: player[speedupProp] 
        };
        schedulerData.assignments[day].ministers.push(appointment);
        schedulerData[assignmentFlag][player.id] = true;
        taken.add(slot.start);
    });

    // Add remaining unscheduled to day's waiting list
    schedulerData.waitingLists[day].push(...unscheduled.map(createWaitingPlayerRecord));
}

/**
 * Schedules the training day (Day 4) fulfilling soldier training quotas.
 * Prioritizes Noble Advisors, overflows to Chief Ministers unless generateDay4Ministers is disabled,
 * in which case unassigned training-qualified players go straight to the waiting list.
 * Each stage uses two rounds: shortest time slots first, then displacement.
 * @param {Array<PlayerObject>} players - Array of eligible players (soldier training >= minDays).
 * @param {number} minDays - Minimum speedup days.
 * @param {SchedulerData} schedulerData - Main data object.
 */
function scheduleTrainingDay(players, minDays, schedulerData) {
    const day = 4;
    const advisorSlots = generateTimeSlots();
    
    // --- STAGE 1: Noble Advisors ---
    
    let unscheduledForAdvisor = players.filter(p => !schedulerData.trainingAssignments[p.id]);
    const assignedAdvisorSlots = [];

    // Round 1: Greedy Assignment
    assignFirstPass(unscheduledForAdvisor, advisorSlots, assignedAdvisorSlots);

    // Round 2: Advisor Displacement
    performDisplacement(unscheduledForAdvisor, assignedAdvisorSlots, (p) => p[SOLDIER_TRAINING]);
    
    // Finalize Advisor Assignments
    const takenAdvisor = new Set(schedulerData.assignments[day].advisors.map(a => a.start));
    assignedAdvisorSlots.forEach(({ player, slot }) => {
        // console.log(`Assigning Noble Advisor: ${player[PLAYER]} (${player[ALLIANCE]}) to ${slot.start}-${slot.end} with ${player[SOLDIER_TRAINING]} days`);
        const appointment = {
            start: slot.start,
            end: slot.end,
            playerId: player.id,
            speedups: Math.round(player[SOLDIER_TRAINING]),
            truegold: player[TRUEGOLD_PIECES],
            temperedTrueGold: player[TEMPERED_TRUEGOLD] || 0,
            trueGoldDust: player[TRUEGOLD_DUST] || 0,
            rawSpeedup: player[SOLDIER_TRAINING]
        };
        schedulerData.assignments[day].advisors.push(appointment);
        schedulerData.trainingAssignments[player.id] = true;
        takenAdvisor.add(slot.start);
    });

    // --- STAGE 2: Chief Minister Overflow ---
    // Candidates: Players qualified for advisor (training >= minDays) but NOT assigned as advisor.
    // When generateDay4Ministers is disabled, skip the spillover entirely; candidates are added to the waiting list below.

    let overflowCandidates = players.filter(p => !schedulerData.trainingAssignments[p.id]);

    if (schedulerData.generateDay4Ministers) {
        const ministerSlots = generateTimeSlots(); // Independent slots for overflow
        const assignedMinisterSlots = [];

        // Round 1: Greedy Assignment for Overflow
        assignFirstPass(overflowCandidates, ministerSlots, assignedMinisterSlots);

        // Round 2: Minister Overflow Displacement (Displace if Training > C+R)
        performDisplacement(overflowCandidates, assignedMinisterSlots, (p) => p[SOLDIER_TRAINING]);

        // Finalize Minister Overflow Assignments
        const takenMinister = new Set(schedulerData.assignments[day].ministers.map(a => a.start));
        assignedMinisterSlots.forEach(({ player, slot }) => {
            const app = {
                start: slot.start,
                end: slot.end,
                playerId: player.id,
                speedups: `${Math.round(player[CONSTRUCTION])} / ${Math.round(player[RESEARCH])}`,
                truegold: player[TRUEGOLD_PIECES],
                temperedTrueGold: player[TEMPERED_TRUEGOLD] || 0,
                trueGoldDust: player[TRUEGOLD_DUST] || 0,
                rawSpeedupSum: player[CONSTRUCTION] + player[RESEARCH]
            };
            schedulerData.assignments[day].ministers.push(app);
            schedulerData.researchAssignments[player.id] = true;
            takenMinister.add(slot.start);
        });
    }

    // Add remaining unassigned to day 4's waiting list
    // overflowCandidates contains those not assigned in Stage 2 (or all candidates when spillover is disabled).
    schedulerData.waitingLists[day].push(...overflowCandidates.map(createWaitingPlayerRecord));
}


/**
 * Assigns players from waiting lists or optional players to the spillover day minister slots.
 * Adds unscheduled players to the spillover waiting list in all cases.
 * @param {SchedulerData} schedulerData - Main data object.
 * @param {number} spilloverDay - The day number to assign spillover players to.
 * @param {Array<WaitingPlayer>} [players=null] - Optional array of WaitingPlayer objects to schedule. Must include playerId, speedups (object with soldier/construction/research), truegold, temperedTrueGold, trueGoldDust, timeSlots.
 */
/** @typedef {WaitingPlayer & {originalDay?: number}} SpilloverCandidate */
function scheduleSpilloverDay(schedulerData, spilloverDay, players = null) {
    const constructDay = schedulerData.constructionKingDay;
    const researchDay = schedulerData.researchKingDay;
    /** @type {Array<SpilloverCandidate>} */
    let candidates;

    if (players) {
        candidates = players;
    } else {
        // Exact original aggregation logic
        /** @type {Array<SpilloverCandidate>} */
        const spilloverCandidates = [];
        /** @type {Set<string>} */
        const seenPlayers = new Set();
        [constructDay, researchDay, 4].forEach(sourceDay => {
            if (sourceDay !== spilloverDay && schedulerData.waitingLists[sourceDay]) {
                schedulerData.waitingLists[sourceDay].forEach(player => {
                    const key = player.playerId;
                    if (!seenPlayers.has(key)) {
                        seenPlayers.add(key);
                        spilloverCandidates.push({ ...player, originalDay: sourceDay });
                    }
                });
            }
        });
        candidates = spilloverCandidates;
    }

    // Exact original assignment logic (unchanged)
    /** @type {Set<string>} */
    const taken = new Set(schedulerData.assignments[spilloverDay].ministers.map(a => a.start));
    /** @type {Array<TimeRange>} */
    const slots = generateTimeSlots();
    /** @type {Array<SpilloverCandidate>} */
    const unscheduled = [];  // Track for universal waiting list addition

    candidates.forEach(candidate => {
        const playerId = candidate.playerId;
        let assigned = false;
        const player = getProcessedPlayerById(playerId);
        if (!player) return;

        for (const slot of slots) {
            if (!taken.has(slot.start) && isSlotAvailable(player, slot.start, slot.end)) {
                const skipPlayer = spilloverDay === 5
                    ? (schedulerData.constructionAssignments[playerId] || schedulerData.researchAssignments[playerId])
                    : (schedulerData.constructionAssignments[playerId] && schedulerData.researchAssignments[playerId]);
                if (!skipPlayer) {
                    // Exact push and flag update as original
                    schedulerData.assignments[spilloverDay].ministers.push({
                         start: slot.start,
                         end: slot.end,
                         playerId: playerId,
                         speedups: `${Math.round(candidate.speedups.construction)} / ${Math.round(candidate.speedups.research)} / ${Math.round(candidate.speedups.soldier)}`,
                         truegold: candidate.truegold,
                         temperedTrueGold: candidate.temperedTrueGold || 0,
                         trueGoldDust: candidate.trueGoldDust || 0
                     });
                    if (!schedulerData.constructionAssignments[playerId]) schedulerData.constructionAssignments[playerId] = true;
                    if (!schedulerData.researchAssignments[playerId]) schedulerData.researchAssignments[playerId] = true;
                    taken.add(slot.start);
                    assigned = true;
                    break;
                }
            }
        }
        if (!assigned) {
            unscheduled.push(candidate);  // Collect in all cases
        }
    });

    // Universal addition: Add unscheduled to waiting list in all cases
    if (unscheduled.length > 0) {
        /** @type {Array<WaitingPlayer>} */
        const toAdd = unscheduled.map(candidate => ({
            playerId: candidate.playerId,
            speedups: { soldier: candidate.speedups.soldier, construction: candidate.speedups.construction, research: candidate.speedups.research },
            truegold: candidate.truegold,
            temperedTrueGold: candidate.temperedTrueGold || 0,
            trueGoldDust: candidate.trueGoldDust || 0,
            timeSlots: candidate.timeSlots
        }));
        schedulerData.waitingLists[spilloverDay].push(...toAdd);
    }
}


// CSV parsing functions have been moved to parse.js



/**
 * Allocates general speedups to the specified categories based on the 'General Used For' field.
 * If 2 categories: 60/40 split (first category gets 60%).
 * If 3 or none: even split.
 * @param {PlayerObject} player - The player object to modify in-place.
 */
function allocateGeneralSpeedups(player) {
    let usedFor = player[GENERAL_USED_FOR].split(',').map(s => s.trim().toLowerCase());
    usedFor = usedFor.map(s => s === 'training' ? 'soldier training' : s);
    usedFor = usedFor.filter(s => s !== '');
    const numCategories = usedFor.length;
    const speedups = player[GENERAL_SPEEDUPS];
    if (numCategories === 0) {
        const split = speedups / 3;
        player[SOLDIER_TRAINING] += split;
        player[CONSTRUCTION] += split;
        player[RESEARCH] += split;
    } else {
        const split = speedups / numCategories;
        usedFor.forEach(cat => {
            if (cat === CATEGORY_SOLDIER_TRAINING) player[SOLDIER_TRAINING] += split;
            else if (cat === CATEGORY_CONSTRUCTION) player[CONSTRUCTION] += split;
            else if (cat === CATEGORY_RESEARCH) player[RESEARCH] += split;
        });
    }
}

/**
 * Creates the minister list: players sorted by the sum of construction and research speedups (descending).
 * @param {Array<PlayerObject>} players - Array of player objects.
 * @returns {Array<PlayerObject>} Sorted minister list.
 */
function createMinisterList(players) {
    return players.slice().sort((a, b) => {
        return (b[CONSTRUCTION] + b[RESEARCH]) - (a[CONSTRUCTION] + a[RESEARCH]);
    });
}

/**
 * Creates the advisor list: players sorted by soldier training speedups (descending).
 * @param {Array<PlayerObject>} players - Array of player objects.
 * @returns {Array<PlayerObject>} Sorted advisor list.
 */
function createAdvisorList(players) {
    return players.slice().sort((a, b) => b[SOLDIER_TRAINING] - a[SOLDIER_TRAINING]);
}

/**
 * Generates an array of half-hour time slots for a day (00:00 to 23:30 UTC).
 * @returns {Array<TimeRange>} Array of time range objects.
 */
function generateTimeSlots() {
    const slots = [];
    for (let hour = 0; hour < 24; hour++) {
        for (let minute = 0; minute < 60; minute += 30) {
            const start = `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
            const endHour = hour + Math.floor((minute+30) / 60);
            const endMinute = minute + 30;
            const endMin = endMinute % 60;
            const end = `${(endHour % 24).toString().padStart(2, '0')}:${endMin.toString().padStart(2, '0')}`;
            slots.push({ start, end });
        }
    }
    return slots;
}



/**
 * Checks if a time slot is available for a player based on their time ranges and overall window.
 * Handles crossing slots (e.g., 23:30-00:00) by checking late-night and early-morning availability.
 * @param {PlayerObject} player - The player object.
 * @param {string} slotStart - Slot start time in HH:MM.
 * @param {string} slotEnd - Slot end time in HH:MM.
 * @returns {boolean} True if the slot is available.
 */
function isSlotAvailable(player, slotStart, slotEnd) {
    const slotStartMin = timeToMinutes(slotStart);
    const slotEndMin = slotEnd === "00:00" ? 1440 : timeToMinutes(slotEnd);
    const slotDuration = slotEndMin >= slotStartMin ? slotEndMin - slotStartMin : (1440 - slotStartMin) + slotEndMin;
    const ranges = player.availableTimeRanges;

    // If no specific ranges, treat as unavailable (this should not happen if validation works correctly)
    if (ranges.length === 0) {
        addError(`Player ${getPlayerDisplayName(player.id)} has no available time ranges. Treating as unavailable.`);
        return false;
    }

    // Compute overall window from all ranges
    const overallStart = Math.min(...ranges.map(r => timeToMinutes(r.start)));
    const overallEnd = Math.max(...ranges.map(r => timeToMinutes(r.end)));

    // Check overall window (for crossing slots, endMin might be 0, handle accordingly)
    const adjustedSlotEndMin = slotEndMin < slotStartMin ? slotEndMin + 1440 : slotEndMin;
    const adjustedOverallEnd = overallEnd < overallStart ? overallEnd + 1440 : overallEnd;

    /* Quick checks for if this slot is completely outside overall available window */
    if (slotEndMin < overallStart) {
        return false;
    }
    if (slotStartMin > adjustedOverallEnd) {
        return false;
    }

    // Crossing slot = consider available (assumes ranges cover 00:00-23:59)
    if (slotEndMin < slotStartMin) {
        return true;
    }

    // Normal slot: calculate total minutes covered by availableTimeRanges
    let totalOverlap = 0;
    ranges.forEach(range => {
        const rangeStartMin = timeToMinutes(range.start);
        const rangeEndMin = timeToMinutes(range.end);
        const overlapStart = Math.max(slotStartMin, rangeStartMin);
        const overlapEnd = Math.min(slotEndMin, rangeEndMin);
        const overlap = Math.max(0, overlapEnd - overlapStart);
        totalOverlap += overlap;
    });
    
    // Available if at least 10 minutes overlap
    return totalOverlap >= 10;
}




/**
 * Builds HTML for message blocks from an array of appointments.
 * Groups appointments into blocks of max 500 chars or 10 lines.
 * @param {Array<Appointment>} appointments - Array of appointment objects.
 * @returns {string} HTML string for message blocks with data-text attributes.
 */
function buildMessageBlocksHTML(appointments) {
    if (appointments.length === 0) {
        return '<p>No assignments to display.</p>';
    }

    const lines = appointments.map(formatAppointmentLine);
    const blocks = [];
    let currentBlock = '';
    let currentBlockLineCount = 0;

    lines.forEach(line => {
        const lineWithNewline = line + '\n';
        const wouldExceedLineLimit = (currentBlockLineCount + 1) > 10;
        const wouldExceedCharLimit = (currentBlock.length + lineWithNewline.length) > 499;
        if (currentBlock.length > 0 && (wouldExceedLineLimit || wouldExceedCharLimit)) {
            blocks.push(currentBlock.trimEnd());
            currentBlock = lineWithNewline;
            currentBlockLineCount = 1;
        } else if (currentBlock.length === 0 && wouldExceedCharLimit) {
            currentBlock = lineWithNewline;
            currentBlockLineCount = 1;
        } else {
            currentBlock += lineWithNewline;
            currentBlockLineCount++;
        }
    });
    if (currentBlock.length > 0) {
        blocks.push(currentBlock.trimEnd());
    }

    let html = '';
    blocks.forEach(block => {
        const escapedText = block.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        html += '<div class="message-block" data-text="' + escapedText + '">';
        html += '<div class="border p-3 mb-3"><div class="row"><div class="col"><pre>' + block + '</pre></div>';
        html += '<div class="col-auto text-end d-flex align-items-start">';
        html += '<button class="btn btn-sm" onclick="copyExportMessage(this)">📋</button>';
        html += '</div></div></div></div>';
    });

    return html;
}

/**
 * Updates the schedule tables and waiting list in the UI.
 * Populates minister tables for days 1, 2, 4, 5 and noble advisor tables for the same days.
 * Also creates hidden message containers for HTML export.
 * @param {Assignments} assignments - Object with day keys and role-specific appointment arrays.
 */
function updateScheduleTables(assignments) {
    const days = [1, 2, 4, 5];
    days.forEach(day => {
        if (assignments[day] && assignments[day].ministers) {
            assignments[day].ministers.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
            populateTable(`day${day}MinisterTable`, assignments[day].ministers);
            createMessageContainer(day, 'ministers', assignments[day].ministers);
        }
        if (assignments[day] && assignments[day].advisors) {
            assignments[day].advisors.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
            populateTable(`day${day}NobleTable`, assignments[day].advisors);
            createMessageContainer(day, 'advisors', assignments[day].advisors);
        }
        if (day !== 3) {
            const secondSectionId = day === 4 ? `day${day}MinisterSection` : `day${day}NobleSection`;
            const secondAppointments = day === 4 ? assignments[day].ministers : assignments[day].advisors;
            if (secondAppointments && secondAppointments.length === 0) {
                document.getElementById(secondSectionId).style.display = 'none';
            }
        }
    });
}

/**
 * Creates or updates a hidden container with pre-rendered message blocks.
 * @param {number} day - The day number (1, 2, 4, or 5).
 * @param {string} role - Either 'ministers' or 'advisors'.
 * @param {Array<Appointment>} appointments - Array of appointment objects.
 * @param {HTMLElement} [target] - Optional target element to append container to. Defaults to document.body.
 */
function createMessageContainer(day, role, appointments, target) {
    const containerId = `day${day}${role === 'ministers' ? 'Minister' : 'Advisor'}Messages`;

    if (target) {
        const container = document.createElement('div');
        container.id = containerId;
        container.style.display = 'none';
        container.innerHTML = buildMessageBlocksHTML(appointments);
        target.appendChild(container);
    } else {
        let container = document.getElementById(containerId);
        if (!container) {
            container = document.createElement('div');
            container.id = containerId;
            container.style.display = 'none';
            document.body.appendChild(container);
        }
        container.innerHTML = buildMessageBlocksHTML(appointments);
    }
}

/**
 * Populates a table with appointment data, showing all 48 time slots.
 * Unfilled slots show empty cells with an Assign button.
 * @param {string} tableId - The ID of the table element.
 * @param {Array<Appointment>} appointments - Array of appointment objects.
 */
function populateTable(tableId, appointments) {
    const tbody = document.querySelector(`#${tableId} tbody`);
    tbody.innerHTML = '';

    const dayMatch = tableId.match(/day(\d+)/);
    const day = dayMatch ? parseInt(dayMatch[1]) : 0;
    const role = tableId.includes('Minister') ? 'ministers' : 'advisors';
    const isNoble = tableId.includes('Noble');

    // Generate all 48 time slots
    const allSlots = generateTimeSlots();

    // Create appointment lookup map by start time
    const appointmentMap = new Map();
    appointments.forEach(app => appointmentMap.set(app.start, app));

    // Populate rows for all slots
    allSlots.forEach(slot => {
        const appointment = appointmentMap.get(slot.start);
        const row = tbody.insertRow();

        // Time slot column
        row.insertCell(0).textContent = `${slot.start}–${slot.end}`;

        if (appointment) {
            // Filled slot
            const playerCell = row.insertCell(1);
            playerCell.textContent = getPlayerDisplayName(appointment.playerId);
            // Add tooltip with detailed player info on hover
            const player = getProcessedPlayerById(appointment.playerId);
            if (player) {
                const timeSlots = player.availableTimeRanges && player.availableTimeRanges.length > 0
                    ? player.availableTimeRanges.map(r => `${r.start}-${r.end}`).join(', ')
                    : 'No available ranges';
                playerCell.title = `${getPlayerDisplayName(appointment.playerId)} - ${formatPlayerSpeedups(player)} - Time Slots: ${timeSlots}`;
            } else {
                playerCell.title = 'Player details unavailable';
            }
            row.insertCell(2).textContent = appointment.speedups;
            if (!isNoble) {
                row.insertCell(3).textContent = appointment.truegold;
                row.insertCell(4).textContent = appointment.temperedTrueGold || 0;
                row.insertCell(5).textContent = appointment.trueGoldDust || 0;
            }

            // Actions Column with Reassign/Remove buttons
            const actionsCell = row.insertCell(isNoble ? 3 : 6);

            const reassignBtn = document.createElement('button');
            reassignBtn.className = 'btn btn-sm btn-outline-primary me-1';
            reassignBtn.textContent = '🔃';
            reassignBtn.onclick = () => openAssignmentModal(appointment.playerId, {
                day: day,
                role: role,
                existingSlotStart: appointment.start,
                existingSlotEnd: appointment.end
            });
            actionsCell.appendChild(reassignBtn);

            const removeBtn = document.createElement('button');
            removeBtn.className = 'btn btn-sm btn-outline-danger';
            removeBtn.innerHTML = '&#10060;';
            removeBtn.title = 'Remove Assignment';
            removeBtn.onclick = () => removeAssignment(day, role, appointment.start, appointment.playerId);
            actionsCell.appendChild(removeBtn);
        } else {
            // Empty slot
            row.insertCell(1).textContent = '';
            row.insertCell(2).textContent = '';
            if (!isNoble) {
                row.insertCell(3).textContent = '';
                row.insertCell(4).textContent = '';
                row.insertCell(5).textContent = '';
            }

            // Actions Column with Assign button
            const actionsCell = row.insertCell(isNoble ? 3 : 6);

            const assignBtn = document.createElement('button');
            assignBtn.className = 'btn btn-sm btn-outline-success';
            assignBtn.textContent = 'Assign';
            assignBtn.onclick = () => openSlotAssignModal(day, role, slot.start, slot.end);
            actionsCell.appendChild(assignBtn);
        }
    });

    // Update header to add Tempered TrueGold, TrueGold Dust, and "Actions" columns if not already present
    const thead = document.querySelector(`#${tableId} thead tr`);
    if (thead) {
        const existingHeaderTexts = Array.from(thead.querySelectorAll('th')).map(th => th.textContent.trim());
        if (!isNoble) {
            if (!existingHeaderTexts.includes('Tempered TrueGold')) {
                const thTemp = document.createElement('th');
                thTemp.textContent = 'Tempered TrueGold';
                thead.appendChild(thTemp);
            }
            if (!existingHeaderTexts.includes('TrueGold Dust')) {
                const thDust = document.createElement('th');
                thDust.textContent = 'TrueGold Dust';
                thead.appendChild(thDust);
            }
        }
        if (!Array.from(thead.querySelectorAll('th')).some(th => th.textContent.includes('Actions'))) {
            const th = document.createElement('th');
            th.textContent = 'Actions';
            thead.appendChild(th);
        }
    }
}

/**
 * Populates the waiting list.
 * @param {Array<WaitingPlayer>} waiting - Array of waiting player objects.
 */
function populateWaitingList(waiting) {
    const ol = document.getElementById('waitingList');
    ol.innerHTML = '';
    if (waiting.length === 0) {
        ol.innerHTML = '<li>No players waiting.</li>';
    } else {
        waiting.forEach(player => {
            const li = document.createElement('li');
            li.className = 'mb-2';
            li.textContent = `${getPlayerDisplayName(player.playerId)} - ${formatPlayerSpeedups(player)} - Time Slots: ${player.timeSlots} `;
            
            // Assign Button
            const assignBtn = document.createElement('button');
            assignBtn.className = 'btn btn-sm btn-success ms-2';
            assignBtn.textContent = 'Assign';
            assignBtn.onclick = () => openAssignmentModal(player.playerId);
            li.appendChild(assignBtn);
            
            ol.appendChild(li);
        });
    }
}

/**
 * Populates a daily waiting list section. Hides the entire section if the list is empty.
 * @param {number} day - The day number (1, 2, 4, or 5).
 * @param {Array<WaitingPlayer>} waiting - Array of waiting player objects for the day.
 */
function populateDailyWaitingList(day, waiting) {
    const section = document.getElementById(`day${day}WaitingSection`);
    const ol = document.getElementById(`day${day}WaitingList`);
    if (!section || !ol) return;
    
    ol.innerHTML = '';
    if (waiting.length === 0) {
        section.style.display = 'none';
    } else {
        section.style.display = 'block';
        waiting.forEach(player => {
            const li = document.createElement('li');
            li.className = 'mb-2';
            li.textContent = `${getPlayerDisplayName(player.playerId)} - ${formatPlayerSpeedups(player)} - Time Slots: ${player.timeSlots} `;
            
            // Assign Button
            const assignBtn = document.createElement('button');
            assignBtn.className = 'btn btn-sm btn-success ms-2';
            assignBtn.textContent = 'Assign';
            assignBtn.onclick = () => openAssignmentModal(player.playerId);
            li.appendChild(assignBtn);
            
            ol.appendChild(li);
        });
    }
}

/**
 * Populates the filtered users list from player IDs.
 * @param {Array<string>} filteredOutPlayerIds - Array of filtered-out player IDs.
 */
function updateFilteredList(filteredOutPlayerIds) {
    const section = document.getElementById('filteredUsersSection');
    const ol = document.getElementById('filteredUsersList');
    if (filteredOutPlayerIds.length > 0) {
        ol.innerHTML = '';
        filteredOutPlayerIds.forEach(playerId => {
            const player = getProcessedPlayerById(playerId);
            if (!player) return;
            const li = document.createElement('li');
            li.className = 'mb-2';
            li.textContent = `${getPlayerDisplayName(playerId)} - ${formatPlayerSpeedups(player)} `;
            
            // Assign Button
            const assignBtn = document.createElement('button');
            assignBtn.className = 'btn btn-sm btn-success ms-2';
            assignBtn.textContent = 'Assign';
            assignBtn.onclick = () => openAssignmentModal(playerId);
            li.appendChild(assignBtn);
            
            ol.appendChild(li);
        });
        section.style.display = 'block';
    } else {
        section.style.display = 'none';
    }
}

/**
 * Creates a pencil rename button.
 * @param {Function} clickHandler - Click handler for the button.
 * @param {string} title - Tooltip title.
 * @param {string} ariaLabel - Accessible label.
 * @returns {HTMLButtonElement} Configured rename button.
 */
function createRenameButton(clickHandler, title, ariaLabel) {
    const renameBtn = document.createElement('button');
    renameBtn.className = 'btn btn-sm btn-icon ms-1';
    renameBtn.textContent = '✏️';
    renameBtn.title = title;
    renameBtn.setAttribute('aria-label', ariaLabel);
    renameBtn.onclick = clickHandler;
    return renameBtn;
}

/**
 * Populates the alliance section with alliance names and rename controls.
 * @returns {void}
 */
function renderAllianceSection() {
    const section = document.getElementById('allianceSection');
    if (!section) return;
    section.innerHTML = '';
    const headingRow = document.createElement('div');
    headingRow.className = 'row mb-2';
    const headingColumn = document.createElement('div');
    headingColumn.className = 'col';
    const heading = document.createElement('h2');
    heading.textContent = 'Alliances';
    headingColumn.appendChild(heading);
    headingRow.appendChild(headingColumn);
    section.appendChild(headingRow);

    const alliances = getAllianceList();
    if (alliances.length === 0) {
        const emptyMessage = document.createElement('p');
        emptyMessage.className = 'text-muted';
        emptyMessage.textContent = 'No alliances.';
        section.appendChild(emptyMessage);
        section.style.display = 'block';
        return;
    }

    const list = document.createElement('ul');
    list.className = 'list-group';
    alliances.forEach(alliance => {
        const item = document.createElement('li');
        item.className = 'list-group-item d-flex align-items-center';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = getFormattedAllianceLabel(alliance.id);
        item.appendChild(nameSpan);
        item.appendChild(createRenameButton(
            () => openRenameDialog('alliance', alliance.id),
            'Rename alliance',
            `Rename alliance ${getFormattedAllianceLabel(alliance.id)}`
        ));
        list.appendChild(item);
    });
    section.appendChild(list);
    section.style.display = 'block';
}

/**
 * Populates the debug table with player time slots if DEBUG is true.
 * Targets the existing #playerInfoSection div in HTML.
 */
function populateDebugTable() {
    if (!DEBUG) return;

    const section = document.getElementById('playerInfoSection');
    if (!section) {
        console.error('Player info section not found');
        return;
    }
    section.innerHTML = `
        <div class="row mb-2">
            <div class="col">
                <h2>Player Information</h2>
            </div>
            <div class="col text-end">
                <button class="btn btn-sm btn-outline-secondary" type="button" id="toggleDebugTable" onclick="toggleTable('debugTableWrapper')">Expand</button>
            </div>
        </div>
        <div id="debugTableWrapper" style="display: none;">
            <div class="row mb-3">
                <div class="col">
                    <div class="input-group">
                        <span class="input-group-text">Filter:</span>
                        <input type="text" class="form-control" id="debugTableFilter" placeholder="Filter by player name..." data-bs-toggle="tooltip" title="Filter by player name. Press Escape to clear.">
                        <button class="btn btn-outline-secondary" type="button" id="debugTableClearFilter">Clear</button>
                    </div>
                </div>
            </div>
            <table id="debugTable" class="table table-striped w-100">
            <thead>
                <tr>
                    <th>Player/Alliance</th>
                    <th>General</th>
                    <th>General Used For</th>
                    <th>Training</th>
                    <th>Construction</th>
                    <th>Tempered TG</th>
                    <th>Research</th>
                    <th>TG Dust</th>
                    <th>TrueGold</th>
                    <th>Time Slots</th>
                    <th></th>
                </tr>
            </thead>
            <tbody></tbody>
        </table>
    `;

    // Set initial visibility based on localStorage
    const button = document.getElementById('toggleDebugTable');
    const wrapper = document.getElementById('debugTableWrapper');
    const isVisible = localStorage.getItem('debugTableWrapperVisible') === 'true';
    if (isVisible) {
        wrapper.style.display = '';
        button.textContent = 'Collapse';
    } else {
        wrapper.style.display = 'none';
        button.textContent = 'Expand';
        localStorage.setItem('debugTableWrapperVisible', 'false');
    }

    const tbody = section.querySelector('#debugTable tbody');
    const sortedPlayers = getAllPlayers().slice().sort((a, b) => {
        const aStr = `${getAllianceName(a.allianceId)}/${a[PLAYER]}`;
        const bStr = `${getAllianceName(b.allianceId)}/${b[PLAYER]}`;
        return aStr.localeCompare(bStr, undefined, { sensitivity: 'base' });
    });
    sortedPlayers.forEach(player => {
        const row = tbody.insertRow();
        row.dataset.playerName = (player[PLAYER] || '').toLowerCase();
        const nameCell = row.insertCell(0);
        nameCell.textContent = `${getAllianceName(player.allianceId)}/${player[PLAYER]}`;
        nameCell.appendChild(createRenameButton(
            () => openRenameDialog('player', player.id),
            'Rename player',
            `Rename player ${player[PLAYER]}`
        ));
        row.insertCell(1).textContent = Math.round(player[GENERAL_SPEEDUPS]);
        row.insertCell(2).textContent = player[GENERAL_USED_FOR];
        row.insertCell(3).textContent = Math.round(player[SOLDIER_TRAINING]);
        row.insertCell(4).textContent = Math.round(player[CONSTRUCTION]);
        row.insertCell(5).textContent = Math.round(player[TEMPERED_TRUEGOLD]) || 0;
        row.insertCell(6).textContent = Math.round(player[RESEARCH]);
        row.insertCell(7).textContent = Math.round(player[TRUEGOLD_DUST]) || 0;
        row.insertCell(8).textContent = Math.round(player[TRUEGOLD_PIECES]);
        const timeSlots = player.availableTimeRanges.length > 0
            ? player.availableTimeRanges.map(range => `${range.start}-${range.end}`).join(', ')
            : 'No available ranges';
        row.insertCell(9).textContent = timeSlots;
        const scheduleCell = row.insertCell(10);
        const scheduleBtn = document.createElement('button');
        scheduleBtn.className = 'btn btn-sm btn-outline-primary';
        scheduleBtn.textContent = 'Schedule';
        scheduleBtn.onclick = () => openAssignmentModal(player.id);
        scheduleCell.appendChild(scheduleBtn);

        const editBtn = document.createElement('button');
        editBtn.className = 'btn btn-sm btn-outline-secondary ms-1';
        editBtn.textContent = 'Edit';
        editBtn.onclick = () => openEditPlayerModal(player.id);
        scheduleCell.appendChild(editBtn);
    });

    const filterInput = document.getElementById('debugTableFilter');
    const clearButton = document.getElementById('debugTableClearFilter');

    filterInput.addEventListener('input', function() {
        const filterValue = filterInput.value.toLowerCase().trim();
        const rows = tbody.querySelectorAll('tr');
        rows.forEach(row => {
            const playerName = row.dataset.playerName || '';
            if (filterValue === '' || playerName.includes(filterValue)) {
                row.style.display = '';
            } else {
                row.style.display = 'none';
            }
        });
    });

    clearButton.addEventListener('click', function() {
        filterInput.value = '';
        const rows = tbody.querySelectorAll('tr');
        rows.forEach(row => {
            row.style.display = '';
        });
    });

    filterInput.addEventListener('keydown', function(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            clearButton.click();
        }
    });

    section.style.display = 'block';
}

/**
 * Applies schedule settings from the form and returns parsing inputs.
 * @param {boolean} isRecalculate - Whether this is a recalculation run.
 * @returns {{minDays: number, constructDay: number, researchDay: number}} Applied settings.
 */
function applyScheduleSettings(isRecalculate) {
    const minDays = parseInt(document.getElementById('minDaysInput').value) || 10;
    const constructDay = parseInt(document.getElementById('constructionKingDay').value) || 1;
    const researchDay = parseInt(document.getElementById('researchKingDay').value) || 2;
    const now = Date.now();
    if (!isRecalculate) {
        schedulerData.creationTimeMS = now;
    }
    schedulerData.lastModifiedTimeMS = now;
    schedulerData.minDays = minDays;
    schedulerData.constructionKingDay = constructDay;
    schedulerData.researchKingDay = researchDay;
    schedulerData.generateDay4Ministers = document.getElementById('generateDay4Ministers').checked;
    schedulerData.generateDay5Assignment = document.getElementById('generateDay5Assignment').checked;
    return { minDays, constructDay, researchDay };
}

/**
 * Initializes assignments, tracking maps, and waiting lists for a calculation run.
 * @param {Array<PlayerObject>} filteredPlayers - Processed players passing the filter.
 * @param {number} minDays - Minimum speedup days threshold.
 * @returns {void}
 */
function initializeScheduleStructures(filteredPlayers, minDays) {
    schedulerData.assignments = {
        1: { ministers: [], advisors: [] },
        2: { ministers: [], advisors: [] },
        3: { ministers: [], advisors: [] },
        4: { ministers: [], advisors: [] },
        5: { ministers: [], advisors: [] }
    };
    schedulerData.constructionAssignments = {};
    schedulerData.researchAssignments = {};
    schedulerData.trainingAssignments = {};
    filteredPlayers.forEach(player => {
        if (player[CONSTRUCTION] + player[RESEARCH] >= minDays) {
            schedulerData.constructionAssignments[player.id] = false;
            schedulerData.researchAssignments[player.id] = false;
        }
        if (player[SOLDIER_TRAINING] >= minDays) {
            schedulerData.trainingAssignments[player.id] = false;
        }
    });
    schedulerData.waitingLists = { 1: [], 2: [], 4: [], 5: [] };
}

/**
 * Calculates the schedule from canonical player tables and updates schedulerData.
 * @param {Array<string>} [errors=[]] - Array of error strings from parsing.
 * @param {boolean} [isRecalculate=false] - If true, preserves creationTimeMS (for recalculate).
 */
function calculateScheduleData(errors = [], isRecalculate = false) {
    const settings = applyScheduleSettings(isRecalculate);
    const { minDays, constructDay, researchDay } = settings;
    refreshProcessedPlayers();
    schedulerData.errors = errors;

    // Filter players based on minimum days
    const filtered = schedulerData.processedPlayers.filter(player => (player[CONSTRUCTION] + player[RESEARCH] >= minDays) || (player[SOLDIER_TRAINING] >= minDays));
    const filteredIds = new Set(filtered.map(player => player.id));
    schedulerData.filteredOutPlayerIds = schedulerData.processedPlayers
        .filter(player => !filteredIds.has(player.id))
        .map(player => player.id);
    initializeScheduleStructures(filtered, minDays);

    // Calculate spillover day (the day in [1,2,5] that is not constructDay or researchDay)
    const spilloverDay = [1, 2, 5].find(d => d !== constructDay && d !== researchDay);

    // Construction buff assignment (Initial Two-Round)
    const constructionList = filtered.filter(player => player[CONSTRUCTION] >= minDays);

    // Research buff assignment (Initial Two-Round)
    const researchList = filtered.filter(player => player[RESEARCH] >= minDays);

    // Advisor assignment for Day 4 (Two Stages, Two Rounds each)
    const trainingList = filtered.filter(player => player[SOLDIER_TRAINING] >= minDays);

    // Only process days > currentDay
    const tasks = [
        { day: constructDay, shouldRun: constructDay > schedulerData.currentDay, fn: () => assignInitialMinisters(constructDay, constructionList, CONSTRUCTION, 'constructionAssignments', schedulerData) },
        { day: researchDay, shouldRun: researchDay > schedulerData.currentDay, fn: () => assignInitialMinisters(researchDay, researchList, RESEARCH, 'researchAssignments', schedulerData) },
        { day: 4, shouldRun: 4 > schedulerData.currentDay, fn: () => scheduleTrainingDay(trainingList, minDays, schedulerData) },
        { day: spilloverDay, shouldRun: spilloverDay > schedulerData.currentDay && (spilloverDay !== 5 || schedulerData.generateDay5Assignment), fn: () => scheduleSpilloverDay(schedulerData, spilloverDay) }
    ];

    tasks.forEach(task => {
        if (task.shouldRun) {
            task.fn();
        }
    });

    validateAndAssignUnassignedPlayers(schedulerData, minDays, spilloverDay);
}

/**
 * Validates that all processed players are either assigned, on a waiting list, or filtered out.
 * Adds qualifying unassigned players to appropriate waiting lists and schedules leftover unassigned players via spillover day.
 * @param {SchedulerData} schedulerData - Main data object.
 * @param {number} minDays - Minimum speedup days threshold.
 * @param {number} spilloverDay - The spillover day to add players to for general access.
 */
function validateAndAssignUnassignedPlayers(schedulerData, minDays, spilloverDay) {
    /** @type {Array<WaitingPlayer>} */
    const unassignedForSpillover = [];
    const allAppointments = Object.values(schedulerData.assignments).flatMap(day => day.ministers.concat(day.advisors));

    schedulerData.processedPlayers.forEach(player => {
        const isAssigned = allAppointments.some(app => app.playerId === player.id);
        if (isAssigned) return;

        // Check if player is on any waiting list
        const isOnAnyWaitingList = Object.values(schedulerData.waitingLists)
            .some(list => list.some(waitingPlayer => waitingPlayer.playerId === player.id));
        if (isOnAnyWaitingList) return;

        if (schedulerData.filteredOutPlayerIds.includes(player.id)) return;

        const totalSpeedups = getAllSpeedupsSum(player);
        addError(`Unassigned player ${getPlayerDisplayName(player.id)} (total speedups: ${totalSpeedups}) not found in assignments, waiting lists, or filtered out. This indicates a data integrity issue.`);

        if (totalSpeedups >= minDays) {
            const waitingPlayer = createWaitingPlayerRecord(player);
            // Add to waiting lists for which the player qualifies
            if (player[CONSTRUCTION] >= minDays) {
                schedulerData.waitingLists[schedulerData.constructionKingDay].push({ ...waitingPlayer });
            }
            if (player[RESEARCH] >= minDays) {
                schedulerData.waitingLists[schedulerData.researchKingDay].push({ ...waitingPlayer });
            }
            if (player[SOLDIER_TRAINING] >= minDays) {
                schedulerData.waitingLists[4].push({ ...waitingPlayer });
            }
            // Collector for spillover scheduling
            unassignedForSpillover.push({ ...waitingPlayer });
        } else {
            schedulerData.filteredOutPlayerIds.push(player.id);
        }
    });

    // Schedule collected unassigned players via spillover
    if (spilloverDay !== 5 || schedulerData.generateDay5Assignment) {
        scheduleSpilloverDay(schedulerData, spilloverDay, unassignedForSpillover);
    }
}

/**
 * Renders the UI based on the provided scheduler data.
 * @param {SchedulerData} data - The data to render.
 * @param {boolean} [scrollToTop=false] - Whether to scroll to the top of Day 1 section.
 * @param {Array<string>} [errors=[]] - Array of error strings to display.
 */
/**
 * Determines the role type for a given day.
 * @param {number} day - The day number.
 * @returns {string} The day role type: 'construction', 'research', 'training', or 'spillover'.
 */
function getDayRole(day) {
    if (day === 4) {
        return 'training';
    }
    if (day === schedulerData.constructionKingDay) {
        return 'construction';
    }
    if (day === schedulerData.researchKingDay) {
        return 'research';
    }
    return 'spillover';
}

/**
 * Updates the speedups column headers for all minister tables dynamically based on schedule roles.
 * Called once per renderUI to batch-update headers before table population.
 * @param {SchedulerData} schedulerData - The current schedule data.
 */
function updateMinisterSpeedupsHeaders(schedulerData) {
    if (!schedulerData || !schedulerData.constructionKingDay || !schedulerData.researchKingDay) {
        console.warn('schedulerData not loaded; skipping minister header updates.');
        return;
    }
    // Calculate spillover day dynamically (matches calculateScheduleData)
    const spilloverDay = [1, 2, 5].find(d => d !== schedulerData.constructionKingDay && d !== schedulerData.researchKingDay);

    // Loop over minister table days and update headers
    [1, 2, 4, 5].forEach(d => {
        try {
            const speedupsHeaderId = `day${d}-minister-speedups-header`;
            const headerElement = document.getElementById(speedupsHeaderId);
            if (headerElement) {  // Exists in HTML
                const dayRole = getDayRole(d);
                if (dayRole === 'construction') {
                    headerElement.textContent = 'Construction';
                } else if (dayRole === 'research') {
                    headerElement.textContent = 'Research';
                } else if (dayRole === 'training') {
                    headerElement.textContent = 'Training';
                } else if (d === spilloverDay) {
                    headerElement.textContent = 'Construction / Research / Training';
                }
                // No match: Leave as HTML default ('Speedups Cn/Rs')
            }
        } catch (error) {
            console.error(`Failed to update speedups header for day ${d}:`, error);
        }
    });
}

/**
 * Updates the speedups column headers for all noble advisor tables dynamically based on schedule roles.
 * Called once per renderUI to batch-update headers before table population.
 * @param {SchedulerData} schedulerData - The current schedule data.
 */
function updateNobleSpeedupsHeaders(schedulerData) {
    if (!schedulerData || !schedulerData.constructionKingDay || !schedulerData.researchKingDay) {
        console.warn('schedulerData not loaded; skipping noble header updates.');
        return;
    }

    [1, 2, 4, 5].forEach(d => {
        try {
            const speedupsHeaderId = `day${d}-noble-speedups-header`;
            const headerElement = document.getElementById(speedupsHeaderId);
            if (headerElement) {
                const dayRole = getDayRole(d);
                if (dayRole === 'training') {
                    headerElement.textContent = 'Training';
                } else if (dayRole === 'construction') {
                    headerElement.textContent = 'Construction';
                } else if (dayRole === 'research') {
                    headerElement.textContent = 'Research';
                } else {
                    headerElement.textContent = 'Training';
                }
            }
        } catch (error) {
            console.error(`Failed to update noble speedups header for day ${d}:`, error);
        }
    });
}

function renderUI(data, scrollToTop = false, errors = []) {
    refreshProcessedPlayers();
    updateMinisterSpeedupsHeaders(data);
    updateNobleSpeedupsHeaders(data);
    renderAllianceSection();
    populateDebugTable();
    updateScheduleTables(data.assignments);
    updateFilteredList(data.filteredOutPlayerIds);
    document.querySelectorAll('.day-section').forEach(el => el.style.display = 'block');

    // Hide Day 5 section if spillover generation is disabled and Day 5 is the spillover day
    if (data.constructionKingDay !== 5 && data.researchKingDay !== 5 && !data.generateDay5Assignment) {
        var day5Section = document.getElementById('day5Section');
        if (day5Section) {
            day5Section.style.display = 'none';
        }
    }

    // Show/hide Day 4 Chief Minister section based on config and content
    const day4MinisterSection = document.getElementById('day4MinisterSection');
    if (day4MinisterSection) {
        const day4MinisterAppointments = data.assignments && data.assignments[4] ? data.assignments[4].ministers : [];
        day4MinisterSection.style.display = (data.generateDay4Ministers !== false && day4MinisterAppointments.length > 0) ? 'block' : 'none';
    }

    // Populate daily waiting lists
    Object.entries(data.waitingLists).forEach(([day, players]) => {
        populateDailyWaitingList(parseInt(day), players);
    });

    updateErrorDisplay();

    if (scrollToTop) {
        document.getElementById('day1HeadingWrapper').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // Sync current day dropdown
    const currentDaySelect = document.getElementById('currentDaySelect');
    if (currentDaySelect) {
        currentDaySelect.value = schedulerData.currentDay;
    }

    document.getElementById('loadingIndicator').style.display = 'none';
}

/**
 * Builds canonical alliance and player tables from parsed CSV player objects.
 * @param {Array<ParsedPlayer>} parsedPlayers - Parsed players with alliance name strings.
 * @returns {void}
 */
function initializeTablesFromParsedPlayers(parsedPlayers) {
    schedulerData.alliances = {};
    schedulerData.players = {};
    schedulerData.nextAllianceId = 1;
    schedulerData.nextPlayerId = 1;
    /** @type {Map<string, string>} */
    const allianceIdByName = new Map();
    parsedPlayers.forEach(parsedPlayer => {
        const allianceName = (parsedPlayer[ALLIANCE] || '').trim();
        let allianceId = allianceIdByName.get(allianceName);
        if (!allianceId) {
            allianceId = createAllianceRecord(allianceName);
            allianceIdByName.set(allianceName, allianceId);
        }
        const playerRecord = createPlayerRecord(parsedPlayer, allianceId);
        insertPlayerRecord(playerRecord);
    });
    refreshProcessedPlayers();
}

/**
 * Processes players, allocates speedups, filters, creates lists, and schedules appointments.
 * @param {Array<ParsedPlayer>} players - Parsed player objects from CSV.
 * @param {Array<string>} [errors=[]] - Parsing errors.
 */
async function processAndSchedule(players, errors = []) {
    clearErrors();
    initializeTablesFromParsedPlayers(players);
    calculateScheduleData(errors, false);
    try {
        await saveCurrentSchedulerData();
    } catch (e) {
        console.error("Failed to save scheduler data to storage", e);
        addError("Failed to save scheduler data. Please check browser storage permissions.");
    }
    renderUI(schedulerData, false, errors);
}

/**
 * Recalculates schedule using existing canonical player tables and current settings.
 * Preserves creation timestamp, updates modification timestamp.
 */
async function recalculateSchedule() {
    if (getAllPlayers().length === 0) {
        alert('No raw player data available. Please import a CSV first.');
        return;
    }

    document.getElementById('loadingIndicator').style.display = 'block';

    calculateScheduleData([], true);

    try {
        await saveCurrentSchedulerData();
    } catch (e) {
        console.error("Failed to save scheduler data", e);
        addError("Failed to save scheduler data. Please check browser storage permissions.");
    }

    renderUI(schedulerData, false, []);
    document.getElementById('loadingIndicator').style.display = 'none';
}



/**
 * @typedef {Object} LegacyPairEntry
 * @property {string} allianceName - Legacy alliance name.
 * @property {string} playerName - Legacy player name.
 * @property {PlayerObject|null} rawRecord - Record sourced from rawPlayers.
 * @property {PlayerObject|null} fallbackRecord - Record sourced from processed/filtered lists.
 * @property {string} sourceType - raw, processed, filtered, or orphan.
 */

/**
 * Builds a collision-safe key for a legacy (alliance, player) name pair.
 * @param {string} allianceName - Alliance name.
 * @param {string} playerName - Player name.
 * @returns {string} Tuple key.
 */
function makeLegacyPairKey(allianceName, playerName) {
    return JSON.stringify([String(allianceName ?? '').trim(), String(playerName ?? '').trim()]);
}

/**
 * Registers a legacy player record in the migration pair map.
 * @param {Map<string, LegacyPairEntry>} pairMap - Pair map to update.
 * @param {PlayerObject} record - Legacy player record.
 * @param {string} sourceType - Source list type.
 * @returns {void}
 */
function registerLegacyPlayerRecord(pairMap, record, sourceType) {
    const allianceName = String((record && record[ALLIANCE]) ?? '').trim();
    const playerName = String((record && record[PLAYER]) ?? '').trim();
    const key = makeLegacyPairKey(allianceName, playerName);
    const existing = pairMap.get(key);
    if (!existing) {
        pairMap.set(key, {
            allianceName,
            playerName,
            rawRecord: sourceType === 'raw' ? record : null,
            fallbackRecord: sourceType === 'raw' ? null : record,
            sourceType
        });
        return;
    }
    if (sourceType === 'raw' && existing.sourceType !== 'raw') {
        existing.rawRecord = record;
        existing.fallbackRecord = null;
        existing.sourceType = 'raw';
    } else if (!existing.fallbackRecord && sourceType !== 'raw') {
        existing.fallbackRecord = record;
    }
}

/**
 * Registers a player name reference found in schedule or waiting data.
 * @param {Map<string, LegacyPairEntry>} pairMap - Pair map to update.
 * @param {string} allianceName - Legacy alliance name.
 * @param {string} playerName - Legacy player name.
 * @returns {void}
 */
function registerLegacyPlayerReference(pairMap, allianceName, playerName) {
    const normalizedAlliance = String(allianceName ?? '').trim();
    const normalizedPlayer = String(playerName ?? '').trim();
    const key = makeLegacyPairKey(normalizedAlliance, normalizedPlayer);
    if (!pairMap.has(key)) {
        pairMap.set(key, {
            allianceName: normalizedAlliance,
            playerName: normalizedPlayer,
            rawRecord: null,
            fallbackRecord: null,
            sourceType: 'orphan'
        });
    }
}

/**
 * Collects every legacy player pair from player lists, appointments, and waiting lists.
 * @param {Object} legacyData - Legacy scheduler data.
 * @returns {Map<string, LegacyPairEntry>} Pair map keyed by tuple key.
 */
function collectLegacyPlayerPairs(legacyData) {
    /** @type {Map<string, LegacyPairEntry>} */
    const pairMap = new Map();
    (legacyData.rawPlayers || []).forEach(record => registerLegacyPlayerRecord(pairMap, record, 'raw'));
    (legacyData.processedPlayers || []).forEach(record => registerLegacyPlayerRecord(pairMap, record, 'processed'));
    (legacyData.filteredOut || []).forEach(record => registerLegacyPlayerRecord(pairMap, record, 'filtered'));
    Object.values(legacyData.assignments || {}).forEach(dayAssignments => {
        if (!dayAssignments) return;
        (dayAssignments.ministers || []).concat(dayAssignments.advisors || []).forEach(appointment => {
            registerLegacyPlayerReference(pairMap, appointment.alliance, appointment.player);
        });
    });
    Object.values(legacyData.waitingLists || {}).forEach(waitingList => {
        (waitingList || []).forEach(waitingPlayer => {
            registerLegacyPlayerReference(pairMap, waitingPlayer.alliance, waitingPlayer.player);
        });
    });
    return pairMap;
}

/**
 * Checks whether two legacy records have identical allocated category fields.
 * @param {PlayerObject} rawRecord - Legacy raw record.
 * @param {PlayerObject} processedRecord - Legacy processed record.
 * @returns {boolean} True if category speedup fields match.
 */
function areLegacyCategoryFieldsEqual(rawRecord, processedRecord) {
    return [SOLDIER_TRAINING, CONSTRUCTION, RESEARCH].every(field => (
        Math.abs((rawRecord[field] || 0) - (processedRecord[field] || 0)) < 0.000001
    ));
}

/**
 * Subtracts an already-applied general-speedup split from a legacy raw record.
 * @param {PlayerObject} rawRecord - Legacy raw record that appears post-allocation.
 * @returns {Object} Corrected raw fields object.
 */
function removeLegacyGeneralSpeedupAllocation(rawRecord) {
    const correctedFields = { ...rawRecord };
    let usedFor = String(correctedFields[GENERAL_USED_FOR] || '').split(',').map(value => value.trim().toLowerCase());
    usedFor = usedFor.map(value => value === 'training' ? 'soldier training' : value).filter(value => value !== '');
    const speedups = correctedFields[GENERAL_SPEEDUPS] || 0;
    const split = usedFor.length === 0 ? speedups / 3 : speedups / usedFor.length;
    if (usedFor.length === 0) {
        correctedFields[SOLDIER_TRAINING] = (correctedFields[SOLDIER_TRAINING] || 0) - split;
        correctedFields[CONSTRUCTION] = (correctedFields[CONSTRUCTION] || 0) - split;
        correctedFields[RESEARCH] = (correctedFields[RESEARCH] || 0) - split;
        return correctedFields;
    }
    usedFor.forEach(category => {
        if (category === CATEGORY_SOLDIER_TRAINING) correctedFields[SOLDIER_TRAINING] = (correctedFields[SOLDIER_TRAINING] || 0) - split;
        else if (category === CATEGORY_CONSTRUCTION) correctedFields[CONSTRUCTION] = (correctedFields[CONSTRUCTION] || 0) - split;
        else if (category === CATEGORY_RESEARCH) correctedFields[RESEARCH] = (correctedFields[RESEARCH] || 0) - split;
    });
    return correctedFields;
}

/**
 * Builds canonical raw fields for a migrated player entry.
 * @param {LegacyPairEntry} entry - Legacy pair entry.
 * @param {Array<string>} warnings - Migration warnings to append to.
 * @returns {Object} Raw fields for player record construction.
 */
function buildLegacyPlayerFields(entry, warnings) {
    if (entry.rawRecord) {
        const generalSpeedups = entry.rawRecord[GENERAL_SPEEDUPS] || 0;
        if (entry.fallbackRecord && generalSpeedups > 0 &&
            areLegacyCategoryFieldsEqual(entry.rawRecord, entry.fallbackRecord)) {
            warnings.push(`Normalized legacy player ${entry.playerName} whose raw record already included general speedups.`);
            return removeLegacyGeneralSpeedupAllocation(entry.rawRecord);
        }
        return entry.rawRecord;
    }
    if (entry.fallbackRecord) {
        warnings.push(`Migrated player ${entry.playerName} without raw data; general speedups reset to avoid double allocation.`);
        return { ...entry.fallbackRecord, [GENERAL_SPEEDUPS]: 0 };
    }
    warnings.push(`Created placeholder player record for unresolved reference ${entry.playerName}.`);
    return {
        [PLAYER]: entry.playerName,
        [GENERAL_SPEEDUPS]: 0,
        [GENERAL_USED_FOR]: '',
        availableTimeRanges: []
    };
}

/**
 * Builds a map from legacy composite player keys to new player IDs.
 * @param {Map<string, LegacyPairEntry>} pairMap - Legacy pair entries.
 * @param {Map<string, string>} pairKeyToPlayerId - New tuple-to-ID map.
 * @param {Array<string>} warnings - Migration warnings to append to.
 * @returns {Map<string, string>} Legacy composite key map.
 */
function buildLegacyKeyToPlayerIdMap(pairMap, pairKeyToPlayerId, warnings) {
    /** @type {Map<string, string>} */
    const legacyKeyToPlayerId = new Map();
    pairMap.forEach((entry, pairKey) => {
        const playerId = pairKeyToPlayerId.get(pairKey);
        [`${entry.playerName}-${entry.allianceName}`, `${entry.allianceName}/${entry.playerName}`].forEach(key => {
            const existingId = legacyKeyToPlayerId.get(key);
            if (existingId && existingId !== playerId) {
                warnings.push(`Ambiguous legacy player key "${key}"; using the first matching player.`);
                return;
            }
            legacyKeyToPlayerId.set(key, playerId);
        });
    });
    return legacyKeyToPlayerId;
}

/**
 * Remaps one legacy appointment to a player ID reference.
 * @param {Object} appointment - Legacy appointment.
 * @param {Map<string, string>} pairKeyToPlayerId - Tuple-to-ID map.
 * @returns {Object|null} Remapped appointment or null when unresolved.
 */
function remapLegacyAppointment(appointment, pairKeyToPlayerId) {
    const playerId = pairKeyToPlayerId.get(makeLegacyPairKey(appointment.alliance, appointment.player));
    if (!playerId) return null;
    const remapped = { ...appointment, playerId };
    delete remapped.alliance;
    delete remapped.player;
    return remapped;
}

/**
 * Remaps all legacy day assignments to player IDs.
 * @param {Object} legacyAssignments - Legacy assignments map.
 * @param {Map<string, string>} pairKeyToPlayerId - Tuple-to-ID map.
 * @returns {Object} Remapped assignments map.
 */
function remapLegacyAssignments(legacyAssignments, pairKeyToPlayerId) {
    /** @type {Object<string, {ministers: Array<Appointment>, advisors: Array<Appointment>}>} */
    const remapped = {};
    Object.entries(legacyAssignments || {}).forEach(([day, dayAssignments]) => {
        const ministers = (dayAssignments.ministers || []).map(appointment => remapLegacyAppointment(appointment, pairKeyToPlayerId)).filter(Boolean);
        const advisors = (dayAssignments.advisors || []).map(appointment => remapLegacyAppointment(appointment, pairKeyToPlayerId)).filter(Boolean);
        remapped[day] = { ministers, advisors };
    });
    return remapped;
}

/**
 * Remaps one legacy waiting player to a player ID reference.
 * @param {WaitingPlayer} waitingPlayer - Legacy waiting player.
 * @param {Map<string, string>} pairKeyToPlayerId - Tuple-to-ID map.
 * @returns {WaitingPlayer|null} Remapped waiting player or null when unresolved.
 */
function remapLegacyWaitingPlayer(waitingPlayer, pairKeyToPlayerId) {
    const playerId = pairKeyToPlayerId.get(makeLegacyPairKey(waitingPlayer.alliance, waitingPlayer.player));
    if (!playerId) return null;
    const remapped = { ...waitingPlayer, playerId };
    delete remapped.alliance;
    delete remapped.player;
    return remapped;
}

/**
 * Remaps legacy waiting lists to player IDs.
 * @param {Object} legacyWaitingLists - Legacy waiting lists map.
 * @param {Map<string, string>} pairKeyToPlayerId - Tuple-to-ID map.
 * @returns {Object<number, Array<WaitingPlayer>>} Remapped waiting lists.
 */
function remapLegacyWaitingLists(legacyWaitingLists, pairKeyToPlayerId) {
    /** @type {Object<number, Array<WaitingPlayer>>} */
    const remapped = {};
    Object.entries(legacyWaitingLists || {}).forEach(([day, waitingList]) => {
        remapped[day] = (waitingList || [])
            .map(waitingPlayer => remapLegacyWaitingPlayer(waitingPlayer, pairKeyToPlayerId))
            .filter(Boolean);
    });
    return remapped;
}

/**
 * Remaps legacy filtered-out player objects to deduplicated player IDs.
 * @param {Array<PlayerObject>} legacyFilteredOut - Legacy filtered-out player objects.
 * @param {Map<string, string>} pairKeyToPlayerId - Tuple-to-ID map.
 * @returns {Array<string>} Deduplicated player IDs.
 */
function remapLegacyFilteredOut(legacyFilteredOut, pairKeyToPlayerId) {
    /** @type {Set<string>} */
    const playerIds = new Set();
    (legacyFilteredOut || []).forEach(player => {
        const playerId = pairKeyToPlayerId.get(makeLegacyPairKey(player[ALLIANCE], player[PLAYER]));
        if (playerId) playerIds.add(playerId);
    });
    return Array.from(playerIds);
}

/**
 * Remaps a legacy tracking map keyed by name strings to player IDs.
 * @param {Object<string, boolean>} legacyMap - Legacy tracking map.
 * @param {Map<string, string>} legacyKeyToPlayerId - Legacy key map.
 * @param {Array<string>} warnings - Migration warnings to append to.
 * @param {string} mapName - Tracking map name for warnings.
 * @returns {Object<string, boolean>} Remapped tracking map.
 */
function remapLegacyTrackingMap(legacyMap, legacyKeyToPlayerId, warnings, mapName) {
    /** @type {Object<string, boolean>} */
    const remapped = {};
    const knownIds = new Set(legacyKeyToPlayerId.values());
    Object.entries(legacyMap || {}).forEach(([key, value]) => {
        const playerId = legacyKeyToPlayerId.get(key) || (knownIds.has(key) ? key : null);
        if (!playerId) {
            warnings.push(`Dropped unresolved entry "${key}" from ${mapName}.`);
            return;
        }
        remapped[playerId] = Boolean(value);
    });
    return remapped;
}

/**
 * Merges legacy playerAssignments flags into ID-keyed tracking maps.
 * @param {Object<string, {ministerAssigned: boolean, advisorAssigned: boolean}>} legacyAssignments - Legacy playerAssignments.
 * @param {Map<string, string>} legacyKeyToPlayerId - Legacy key map.
 * @param {Object} normalized - New normalized data object.
 * @param {Array<string>} warnings - Migration warnings to append to.
 * @returns {void}
 */
function mergeLegacyPlayerAssignments(legacyAssignments, legacyKeyToPlayerId, normalized, warnings) {
    if (!legacyAssignments) return;
    Object.entries(legacyAssignments).forEach(([key, flags]) => {
        const playerId = legacyKeyToPlayerId.get(key);
        if (!playerId) {
            warnings.push(`Dropped unresolved playerAssignments entry "${key}".`);
            return;
        }
        if (flags && flags.ministerAssigned) {
            normalized.constructionAssignments[playerId] = true;
            normalized.researchAssignments[playerId] = true;
        }
        if (flags && flags.advisorAssigned) {
            normalized.trainingAssignments[playerId] = true;
        }
    });
}

/**
 * Fills missing schedule defaults on normalized data.
 * @param {Object} data - Normalized scheduler data to modify.
 * @returns {Object} The same data object with defaults applied.
 */
function normalizeSchedulerSettings(data) {
    data.schemaVersion = DATA_SCHEMA_VERSION;
    data.constructionKingDay = data.constructionKingDay ?? 1;
    data.researchKingDay = data.researchKingDay ?? 2;
    data.currentDay = data.currentDay ?? 0;
    data.generateDay4Ministers = data.generateDay4Ministers ?? true;
    data.generateDay5Assignment = data.generateDay5Assignment ?? true;
    if (data.minHours !== undefined) {
        data.minDays = data.minHours;
        delete data.minHours;
    }
    data.minDays = data.minDays ?? 10;
    data.assignments = data.assignments || {};
    [1, 2, 3, 4, 5].forEach(day => {
        const dayAssignments = data.assignments[day] || {};
        data.assignments[day] = {
            ministers: Array.isArray(dayAssignments.ministers) ? dayAssignments.ministers : [],
            advisors: Array.isArray(dayAssignments.advisors) ? dayAssignments.advisors : []
        };
    });
    data.waitingLists = data.waitingLists || {};
    [1, 2, 4, 5].forEach(day => {
        data.waitingLists[day] = Array.isArray(data.waitingLists[day]) ? data.waitingLists[day] : [];
    });
    data.constructionAssignments = data.constructionAssignments || {};
    data.researchAssignments = data.researchAssignments || {};
    data.trainingAssignments = data.trainingAssignments || {};
    data.filteredOutPlayerIds = Array.isArray(data.filteredOutPlayerIds) ? data.filteredOutPlayerIds : [];
    data.errors = Array.isArray(data.errors) ? data.errors : [];
    return data;
}

/**
 * Gets the maximum numeric record ID from a record table.
 * @param {Object<string, Object>} records - Table keyed by ID.
 * @returns {number} Maximum numeric ID or 0.
 */
function getMaxNumericRecordId(records) {
    return Object.values(records || {}).reduce((maxId, record) => {
        const numericId = parseInt(record && record.id, 10);
        return !isNaN(numericId) && numericId > maxId ? numericId : maxId;
    }, 0);
}

/**
 * Ensures sequential ID counters are greater than all existing record IDs.
 * @param {Object} data - Normalized scheduler data to modify.
 * @returns {Object} The same data object with normalized counters.
 */
function normalizeSchedulerCounters(data) {
    data.nextAllianceId = Math.max(parseInt(data.nextAllianceId, 10) || 1, getMaxNumericRecordId(data.alliances) + 1);
    data.nextPlayerId = Math.max(parseInt(data.nextPlayerId, 10) || 1, getMaxNumericRecordId(data.players) + 1);
    return data;
}

/**
 * Normalizes already-migrated v2 scheduler data.
 * @param {Object} data - Scheduler data in v2 shape.
 * @returns {Object} Normalized data.
 */
function normalizeV2SchedulerData(data) {
    const normalized = JSON.parse(JSON.stringify(data));
    delete normalized.rawPlayers;
    delete normalized.processedPlayers;
    delete normalized.filteredOut;
    delete normalized.playerAssignments;
    normalized.alliances = normalized.alliances || {};
    normalized.players = normalized.players || {};
    Object.keys(normalized.alliances).forEach(allianceId => {
        const alliance = normalized.alliances[allianceId] || {};
        normalized.alliances[allianceId] = { id: allianceId, name: String(alliance.name ?? '') };
    });
    Object.keys(normalized.players).forEach(playerId => {
        const player = normalized.players[playerId] || {};
        normalized.players[playerId] = buildCanonicalPlayerRecord(playerId, player.allianceId, player);
    });
    normalizeSchedulerSettings(normalized);
    return normalizeSchedulerCounters(normalized);
}

/**
 * Migrates legacy name-string scheduler data into the ID-based schema.
 * @param {Object} legacyData - Legacy scheduler data.
 * @returns {Object} Migrated normalized v2 data.
 */
function migrateLegacySchedulerData(legacyData) {
    const normalized = JSON.parse(JSON.stringify(legacyData));
    delete normalized.rawPlayers;
    delete normalized.processedPlayers;
    delete normalized.filteredOut;
    delete normalized.playerAssignments;
    /** @type {Array<string>} */
    const warnings = Array.isArray(normalized.errors) ? normalized.errors.slice() : [];
    const pairMap = collectLegacyPlayerPairs(legacyData);
    normalized.alliances = {};
    normalized.players = {};
    /** @type {Map<string, string>} */
    const allianceIdByName = new Map();
    /** @type {Map<string, string>} */
    const pairKeyToPlayerId = new Map();
    let nextAllianceId = 1;
    let nextPlayerId = 1;
    pairMap.forEach((entry, pairKey) => {
        let allianceId = allianceIdByName.get(entry.allianceName);
        if (!allianceId) {
            allianceId = String(nextAllianceId++);
            allianceIdByName.set(entry.allianceName, allianceId);
            normalized.alliances[allianceId] = { id: allianceId, name: entry.allianceName };
        }
        const rawFields = buildLegacyPlayerFields(entry, warnings);
        const playerId = String(nextPlayerId++);
        normalized.players[playerId] = buildCanonicalPlayerRecord(playerId, allianceId, rawFields);
        pairKeyToPlayerId.set(pairKey, playerId);
    });
    normalized.nextAllianceId = nextAllianceId;
    normalized.nextPlayerId = nextPlayerId;
    const legacyKeyToPlayerId = buildLegacyKeyToPlayerIdMap(pairMap, pairKeyToPlayerId, warnings);
    normalized.assignments = remapLegacyAssignments(legacyData.assignments, pairKeyToPlayerId);
    normalized.waitingLists = remapLegacyWaitingLists(legacyData.waitingLists, pairKeyToPlayerId);
    normalized.filteredOutPlayerIds = remapLegacyFilteredOut(legacyData.filteredOut, pairKeyToPlayerId);
    normalized.constructionAssignments = remapLegacyTrackingMap(legacyData.constructionAssignments, legacyKeyToPlayerId, warnings, 'constructionAssignments');
    normalized.researchAssignments = remapLegacyTrackingMap(legacyData.researchAssignments, legacyKeyToPlayerId, warnings, 'researchAssignments');
    normalized.trainingAssignments = remapLegacyTrackingMap(legacyData.trainingAssignments, legacyKeyToPlayerId, warnings, 'trainingAssignments');
    mergeLegacyPlayerAssignments(legacyData.playerAssignments, legacyKeyToPlayerId, normalized, warnings);
    normalized.errors = warnings;
    normalizeSchedulerSettings(normalized);
    return normalizeSchedulerCounters(normalized);
}

/**
 * Dispatches scheduler data to the correct migration/normalization path.
 * @param {Object} data - Loaded or imported scheduler data.
 * @returns {Object} Normalized v2 data.
 */
function migrateSchedulerData(data) {
    if (data && data.schemaVersion === DATA_SCHEMA_VERSION && data.players && data.alliances) {
        return normalizeV2SchedulerData(data);
    }
    return migrateLegacySchedulerData(data);
}

/**
 * Resets the global schedulerData object to defaults before loading.
 * @returns {void}
 */
function resetSchedulerDataState() {
    Object.keys(schedulerData).forEach(key => delete schedulerData[key]);
    Object.assign(schedulerData, {
        schemaVersion: DATA_SCHEMA_VERSION,
        alliances: {},
        players: {},
        nextAllianceId: 1,
        nextPlayerId: 1,
        processedPlayers: [],
        assignments: { 1: {ministers: [], advisors: []}, 2: {ministers: [], advisors: []}, 3: {ministers: [], advisors: []}, 4: {ministers: [], advisors: []}, 5: {ministers: [], advisors: []} },
        waitingLists: { 1: [], 2: [], 4: [], 5: [] },
        filteredOutPlayerIds: [],
        errors: [],
        constructionAssignments: {},
        researchAssignments: {},
        trainingAssignments: {},
        minDays: 10,
        creationTimeMS: 0,
        lastModifiedTimeMS: 0,
        constructionKingDay: 1,
        researchKingDay: 2,
        generateDay4Ministers: true,
        generateDay5Assignment: true,
        currentDay: 0
    });
}

/**
 * Reports missing player/alliance references as data errors.
 * @returns {void}
 */
function validateSchedulerDataReferences() {
    /** @type {Set<string>} */
    const missingPlayerIds = new Set();
    const playerIds = new Set(Object.keys(schedulerData.players));
    Object.values(schedulerData.assignments).forEach(dayAssignments => {
        if (!dayAssignments) return;
        (dayAssignments.ministers || []).concat(dayAssignments.advisors || []).forEach(appointment => {
            if (appointment.playerId && !playerIds.has(appointment.playerId)) missingPlayerIds.add(appointment.playerId);
        });
    });
    Object.values(schedulerData.waitingLists).forEach(waitingList => {
        (waitingList || []).forEach(waitingPlayer => {
            if (waitingPlayer.playerId && !playerIds.has(waitingPlayer.playerId)) missingPlayerIds.add(waitingPlayer.playerId);
        });
    });
    schedulerData.filteredOutPlayerIds.forEach(playerId => {
        if (!playerIds.has(playerId)) missingPlayerIds.add(playerId);
    });
    [schedulerData.constructionAssignments, schedulerData.researchAssignments, schedulerData.trainingAssignments].forEach(trackingMap => {
        Object.keys(trackingMap).forEach(playerId => {
            if (!playerIds.has(playerId)) missingPlayerIds.add(playerId);
        });
    });
    missingPlayerIds.forEach(playerId => addError(`Missing player record for ID ${playerId}.`));
    Object.values(schedulerData.players).forEach(player => {
        if (player.allianceId && !getAllianceRecord(player.allianceId)) {
            addError(`Player ${player.id} references missing alliance ID ${player.allianceId}.`);
        }
    });
}

/**
 * Syncs schedule setting inputs from schedulerData.
 * @returns {void}
 */
function syncSchedulerInputs() {
    const minDaysInput = document.getElementById('minDaysInput');
    if (minDaysInput) minDaysInput.value = schedulerData.minDays || 10;
    const constructionDayInput = document.getElementById('constructionKingDay');
    if (constructionDayInput) constructionDayInput.value = schedulerData.constructionKingDay;
    const researchDayInput = document.getElementById('researchKingDay');
    if (researchDayInput) researchDayInput.value = schedulerData.researchKingDay;
    const generateDay4Input = document.getElementById('generateDay4Ministers');
    if (generateDay4Input) generateDay4Input.checked = schedulerData.generateDay4Ministers;
    const generateDay5Input = document.getElementById('generateDay5Assignment');
    if (generateDay5Input) generateDay5Input.checked = schedulerData.generateDay5Assignment;
}

/**
 * Loads the scheduler system with the provided data, migrating legacy shapes.
 * Populates the internal state and updates the UI.
 * @param {SchedulerData|Object} data - The scheduler data to load.
 * @returns {void}
 */
function loadSchedulerSystem(data) {
    const normalizedData = migrateSchedulerData(data);
    resetSchedulerDataState();
    Object.assign(schedulerData, normalizedData);
    refreshProcessedPlayers();
    validateSchedulerDataReferences();
    syncSchedulerInputs();
    renderUI(schedulerData);
    console.log(`Loaded scheduler data created at ${new Date(data.creationTimeMS).toLocaleString()}`);
}

/**
 * Builds a canonical snapshot of schedulerData for persistence/export.
 * @returns {Object} Serializable canonical data excluding derived processedPlayers.
 */
function serializeSchedulerData() {
    return {
        schemaVersion: DATA_SCHEMA_VERSION,
        alliances: JSON.parse(JSON.stringify(schedulerData.alliances)),
        players: JSON.parse(JSON.stringify(schedulerData.players)),
        nextAllianceId: schedulerData.nextAllianceId,
        nextPlayerId: schedulerData.nextPlayerId,
        assignments: JSON.parse(JSON.stringify(schedulerData.assignments)),
        waitingLists: JSON.parse(JSON.stringify(schedulerData.waitingLists)),
        filteredOutPlayerIds: schedulerData.filteredOutPlayerIds.slice(),
        constructionAssignments: { ...schedulerData.constructionAssignments },
        researchAssignments: { ...schedulerData.researchAssignments },
        trainingAssignments: { ...schedulerData.trainingAssignments },
        minDays: schedulerData.minDays,
        creationTimeMS: schedulerData.creationTimeMS,
        lastModifiedTimeMS: schedulerData.lastModifiedTimeMS,
        constructionKingDay: schedulerData.constructionKingDay,
        researchKingDay: schedulerData.researchKingDay,
        generateDay4Ministers: schedulerData.generateDay4Ministers,
        generateDay5Assignment: schedulerData.generateDay5Assignment,
        currentDay: schedulerData.currentDay,
        errors: schedulerData.errors.slice()
    };
}

/**
 * Saves a canonical snapshot of current schedulerData to persistent storage.
 * @returns {Promise<void>}
 */
async function saveCurrentSchedulerData() {
    await saveSchedulerData(serializeSchedulerData());
}

/**
 * Checks for and loads the most recent scheduler data from storage if it is less than 5 days old.
 */
async function loadRecentData() {
    try {
        const recentData = await getMostRecentSchedulerData();
        if (recentData) {
            const fiveDaysInMs = 5 * 24 * 60 * 60 * 1000;
            const age = Date.now() - recentData.creationTimeMS;
            if (age < fiveDaysInMs) {
                console.log('Found recent data, loading...');
                loadSchedulerSystem(recentData);
            } else {
                console.log('Recent data found but it is older than 5 days. Ignoring.');
            }
        } else {
            console.log('No recent data found.');
        }
    } catch (loadError) {
        console.warn('Error loading scheduler system:', loadError);
    }
}

/**
 * Exports the current scheduler data to a JSON file.
 */
function exportSchedulerData() {
    if (!schedulerData.creationTimeMS) {
        alert('No data to export. Please process a CSV file first.');
        return;
    }
    
    const dataStr = JSON.stringify(serializeSchedulerData(), null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `scheduler_data_${schedulerData.creationTimeMS}.json`;
    document.body.appendChild(a);
    a.click();
    
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

/**
 * Validates if the object has the required SchedulerData fields.
 * @param {Object} data - The object to check.
 * @returns {boolean} True if valid.
 */
function isValidSchedulerData(data) {
    if (!data || typeof data !== 'object') return false;
    const isV2 = data.schemaVersion === DATA_SCHEMA_VERSION &&
        Object.prototype.hasOwnProperty.call(data, 'players') &&
        Object.prototype.hasOwnProperty.call(data, 'alliances');
    const requiredFields = isV2
        ? ['players', 'alliances', 'assignments', 'creationTimeMS']
        : ['rawPlayers', 'processedPlayers', 'assignments', 'creationTimeMS'];
    const hasThreshold = Object.prototype.hasOwnProperty.call(data, 'minDays') || Object.prototype.hasOwnProperty.call(data, 'minHours');
    return requiredFields.every(field => Object.prototype.hasOwnProperty.call(data, field)) && hasThreshold;
}

// Event Listeners for Import/Export

// Auto-load on startup
document.addEventListener('DOMContentLoaded', () => {
    loadRecentData();
    // Initialize modals
    // @ts-ignore
    new bootstrap.Modal(document.getElementById('addPlayerModal'));
    // @ts-ignore
    new bootstrap.Modal(document.getElementById('assignmentModal'));
    // @ts-ignore
    new bootstrap.Modal(document.getElementById('removeUserModal'));
    // @ts-ignore
    new bootstrap.Modal(document.getElementById('renameEntityModal'));

    // Populate alliance choices whenever the Add Player modal opens.
    document.getElementById('addPlayerModal').addEventListener('show.bs.modal', function() {
        if (!this.getAttribute('data-edit-player-id')) {
            populateAllianceSelect(null);
        }
    });

    // Reset addPlayerModal to "Add Player" state after close
    document.getElementById('addPlayerModal').addEventListener('hidden.bs.modal', function() {
        const modal = document.getElementById('addPlayerModal');
        modal.removeAttribute('data-edit-player-id');
        document.querySelector('#addPlayerModal .modal-title').textContent = 'Add Player';
        const submitBtn = document.querySelector('#addPlayerModal .btn-primary');
        submitBtn.textContent = 'Add Player';
        submitBtn.onclick = submitAddPlayer;
        document.getElementById('addPlayerForm').reset();
        handleAllianceSelectChange();
    });

    document.getElementById('renameEntityModal').addEventListener('hidden.bs.modal', resetRenameDialog);

    document.getElementById('slotAssignFilterInput').addEventListener('input', populateSlotAssignPlayerList);
    document.getElementById('slotAssignFilterInput').addEventListener('keydown', function(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            clearSlotAssignFilter();
        }
    });
    document.getElementById('slotAssignClearFilter').addEventListener('click', clearSlotAssignFilter);

    // Current day selector event listener
    document.getElementById('currentDaySelect').addEventListener('change', async function() {
        schedulerData.currentDay = parseInt(this.value);
        await saveCurrentSchedulerData();
    });

    // Player Form modal and copy functionality
    document.getElementById('playerFormBtn').addEventListener('click', function() {
        new bootstrap.Modal(document.getElementById('playerFormModal')).show();
    });

    document.getElementById('copyPlayerFormBtn').addEventListener('click', function() {
        const formContent = document.getElementById('playerFormContent').textContent;
        copyToClipboard(formContent);
    });

    // Copy CSV header template to the clipboard (tab-separated so pasting into a spreadsheet gives one cell per column)
    document.getElementById('copyCsvHeaderBtn').addEventListener('click', function() {
        const csvHeaderButton = document.getElementById('copyCsvHeaderBtn');
        const originalLabel = csvHeaderButton.textContent;
        copyToClipboard(CSV_HEADER_TEMPLATE.join('\t'));
        csvHeaderButton.textContent = 'Copied!';
        setTimeout(function() {
            csvHeaderButton.textContent = originalLabel;
        }, 1500);
    });

    // Setup event listeners after DOM is loaded

    // Event listener for CSV file input
    document.getElementById('csvFileInput').addEventListener('change', function(event) {
        const file = event.target.files[0];
        if (file) {
            document.getElementById('loadingIndicator').style.display = 'block';
            // Reset error box
            const errorBoxWrapper = document.getElementById('errorBoxWrapper');
            if (errorBoxWrapper) {
                errorBoxWrapper.style.display = 'none';
            }
            
            const reader = new FileReader();
            reader.onload = function(e) {
                const csvText = e.target.result;
                const { players, errors } = parseCsvToObjects(csvText);
                // Process and schedule
                processAndSchedule(players, errors);
            };
            reader.readAsText(file);
        }
    });

    // Event listeners for Import/Export
    document.getElementById('exportBtn').addEventListener('click', exportSchedulerData);
    document.getElementById('exportExcelBtn').addEventListener('click', exportToExcel);
    document.getElementById('exportHtmlBtn').addEventListener('click', exportToHtml);

    const importBtn = document.getElementById('importBtn');
    const jsonFileInput = document.getElementById('jsonFileInput');

    importBtn.addEventListener('click', function() {
        jsonFileInput.click();
    });

    jsonFileInput.addEventListener('change', function(event) {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async function(e) {
            try {
                const text = e.target.result;
                const data = JSON.parse(text);

                if (isValidSchedulerData(data)) {
                    loadSchedulerSystem(data);
                    // Save normalized data to OPFS
                    await saveCurrentSchedulerData();
                } else {
                    alert('Invalid scheduler data file. Missing required fields.');
                }
            } catch (error) {
                console.error('Error importing file:', error);
                alert('Error parsing JSON file.');
            } finally {
                // Reset input so same file can be selected again if needed
                jsonFileInput.value = '';
            }
        };
        reader.readAsText(file);
    });
});

// --- Management Logic ---

/**
 * Shows a management notification banner.
 * @param {string} message - Message text.
 * @param {string} alertClass - Bootstrap alert class string.
 * @returns {void}
 */
function showManagementNotification(message, alertClass) {
    const notification = document.getElementById('assignmentNotification');
    if (!notification) return;
    document.getElementById('assignmentNotificationText').textContent = message;
    notification.className = alertClass;
    notification.style.display = 'block';
}

/**
 * Shows a management error notification.
 * @param {string} message - Error message.
 * @returns {void}
 */
function showManagementError(message) {
    showManagementNotification(message, 'alert alert-danger alert-dismissible fade show');
}

/**
 * Populates the Add/Edit Player alliance dropdown.
 * @param {string|null} selectedAllianceId - Alliance ID to preselect.
 * @returns {void}
 */
function populateAllianceSelect(selectedAllianceId) {
    const select = document.getElementById('playerAllianceSelect');
    if (!select) return;
    select.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select alliance...';
    select.appendChild(placeholder);
    const alliances = getAllianceList();
    alliances.forEach(alliance => {
        const option = document.createElement('option');
        option.value = alliance.id;
        option.textContent = getFormattedAllianceLabel(alliance.id);
        select.appendChild(option);
    });
    const createOption = document.createElement('option');
    createOption.value = '__new__';
    createOption.textContent = 'Create new alliance...';
    select.appendChild(createOption);
    select.value = selectedAllianceId || (alliances.length === 0 ? '__new__' : '');
    handleAllianceSelectChange();
}

/**
 * Shows or hides the new alliance name input based on dropdown selection.
 * @returns {void}
 */
function handleAllianceSelectChange() {
    const select = document.getElementById('playerAllianceSelect');
    const input = document.getElementById('newAllianceNameInput');
    if (!select || !input) return;
    input.style.display = select.value === '__new__' ? 'block' : 'none';
}

/**
 * Resolves the alliance selection from the player form into an existing or new alliance.
 * @param {FormData} formData - Player form data.
 * @returns {{allianceId: string|null, allianceName: string, isNewAlliance: boolean}|null} Selection or null when invalid.
 */
function resolveAllianceSelectionFromForm(formData) {
    const selectedValue = String(formData.get('allianceId') || '');
    if (selectedValue === '__new__') {
        const newName = String(formData.get('newAllianceName') || '').trim();
        if (!newName) return null;
        const existingId = findAllianceIdByName(newName);
        if (existingId) {
            return { allianceId: existingId, allianceName: newName, isNewAlliance: false };
        }
        return { allianceId: null, allianceName: newName, isNewAlliance: true };
    }
    if (!selectedValue || !getAllianceRecord(selectedValue)) return null;
    return { allianceId: selectedValue, allianceName: getAllianceName(selectedValue), isNewAlliance: false };
}

/**
 * Reads the Add/Edit Player form into raw player fields.
 * @returns {{formData: FormData, rawFields: Object}} Form data and raw fields.
 */
function readPlayerFormFields() {
    const form = document.getElementById('addPlayerForm');
    const formData = new FormData(form);
    /** @type {Array<string>} */
    const checkedCategories = [];
    if (formData.get('useSoldierTraining')) checkedCategories.push('Soldier Training');
    if (formData.get('useConstruction')) checkedCategories.push('Construction');
    if (formData.get('useResearch')) checkedCategories.push('Research');
    /** @type {Object} */
    const rawFields = {
        [PLAYER]: String(formData.get('player') || '').trim(),
        [GENERAL_SPEEDUPS]: parseFloat(String(formData.get('generalSpeedups') || '0')) || 0,
        [GENERAL_USED_FOR]: checkedCategories.join(', '),
        [SOLDIER_TRAINING]: parseFloat(String(formData.get('soldierTraining') || '0')) || 0,
        [CONSTRUCTION]: parseFloat(String(formData.get('construction') || '0')) || 0,
        [RESEARCH]: parseFloat(String(formData.get('research') || '0')) || 0,
        [TRUEGOLD_PIECES]: parseFloat(String(formData.get('truegoldPieces') || '0')) || 0,
        [TEMPERED_TRUEGOLD]: parseFloat(String(formData.get('temperedTrueGold') || '0')) || 0,
        [TRUEGOLD_DUST]: parseFloat(String(formData.get('trueGoldDust') || '0')) || 0,
        [TIME_SLOT_START_UTC]: normalizeTime(String(formData.get('timeSlotStartUtc') || '')) || '00:00',
        [TIME_SLOT_END_UTC]: normalizeTime(String(formData.get('timeSlotEndUtc') || '')) || '23:59',
        [ALL_TIMES]: String(formData.get('allTimes') || '')
    };
    rawFields.availableTimeRanges = parseTimeRanges(rawFields[ALL_TIMES]);
    const overallRanges = parseTimeRanges(`${rawFields[TIME_SLOT_START_UTC]}-${rawFields[TIME_SLOT_END_UTC]}`);
    rawFields.availableTimeRanges = mergeAdjacentRanges(unionTimeRanges(overallRanges.concat(rawFields.availableTimeRanges)));
    return { formData, rawFields };
}

/**
 * Validates the player form fields and returns the resolved alliance selection.
 * @param {FormData} formData - Player form data.
 * @param {Object} rawFields - Parsed raw player fields.
 * @returns {{allianceId: string|null, allianceName: string, isNewAlliance: boolean}|null} Selection or null when invalid.
 */
function validatePlayerFormInput(formData, rawFields) {
    if (!rawFields[PLAYER]) {
        showManagementError('Player name is required.');
        return null;
    }
    const selection = resolveAllianceSelectionFromForm(formData);
    if (!selection) {
        showManagementError('Please select an alliance or enter a new alliance name.');
        return null;
    }
    if (!rawFields.availableTimeRanges || rawFields.availableTimeRanges.length === 0) {
        const allianceLabel = selection.allianceId ? getAllianceName(selection.allianceId) : selection.allianceName;
        showManagementError(`No valid time formats found for player ${rawFields[PLAYER]} (${allianceLabel}).`);
        return null;
    }
    return selection;
}

/**
 * Warns when a player name duplicates another player in the same alliance.
 * @param {string} allianceId - Alliance ID.
 * @param {string} playerName - Player name.
 * @param {string|null} excludePlayerId - Player ID to exclude from the duplicate check.
 * @returns {boolean} True when it is safe to continue.
 */
function confirmDuplicatePlayerName(allianceId, playerName, excludePlayerId) {
    const duplicate = findDuplicatePlayer(allianceId, playerName, excludePlayerId);
    if (!duplicate) return true;
    return window.confirm(`A player named "${playerName}" already exists in alliance "${getAllianceName(allianceId)}". Continue anyway?`);
}

/**
 * Warns when an alliance name duplicates another alliance.
 * @param {string} allianceName - Alliance name.
 * @param {string|null} excludeAllianceId - Alliance ID to exclude from the duplicate check.
 * @returns {boolean} True when it is safe to continue.
 */
function confirmDuplicateAllianceName(allianceName, excludeAllianceId) {
    const duplicate = findDuplicateAlliance(allianceName, excludeAllianceId);
    if (!duplicate) return true;
    return window.confirm(`An alliance named "${allianceName}" already exists. Continue anyway?`);
}

/** @type {{entityType: string, entityId: string}|null} */
let currentRenameTarget = null;

/**
 * Opens the shared rename dialog for a player or alliance.
 * @param {string} entityType - 'player' or 'alliance'.
 * @param {string} entityId - Target entity ID.
 * @returns {void}
 */
function openRenameDialog(entityType, entityId) {
    let currentName = '';
    if (entityType === 'player') {
        const player = getPlayerRecord(entityId);
        if (!player) return;
        currentName = player[PLAYER];
        document.getElementById('renameEntityModalTitle').textContent = 'Rename Player';
        document.getElementById('renameEntityLabel').textContent = 'Player Name';
        document.getElementById('renameEntityHelp').textContent = 'Changes the player name in every schedule, waiting list, message, and export.';
    } else {
        const alliance = getAllianceRecord(entityId);
        if (!alliance) return;
        currentName = alliance.name;
        document.getElementById('renameEntityModalTitle').textContent = 'Rename Alliance';
        document.getElementById('renameEntityLabel').textContent = 'Alliance Name';
        document.getElementById('renameEntityHelp').textContent = 'Changes the alliance name in every schedule, waiting list, message, and export.';
    }
    currentRenameTarget = { entityType, entityId };
    document.getElementById('renameEntityInput').value = currentName;
    new bootstrap.Modal(document.getElementById('renameEntityModal')).show();
}

/**
 * Resets the shared rename dialog state after it closes.
 * @returns {void}
 */
function resetRenameDialog() {
    currentRenameTarget = null;
    const input = document.getElementById('renameEntityInput');
    if (input) input.value = '';
}

/**
 * Applies the rename dialog change to the canonical table and rerenders.
 * @returns {void}
 */
function submitRenameEntity() {
    if (!currentRenameTarget) return;
    const newName = (document.getElementById('renameEntityInput').value || '').trim();
    if (!newName) {
        document.getElementById('renameEntityHelp').textContent = 'Name cannot be empty.';
        return;
    }
    const { entityType, entityId } = currentRenameTarget;
    if (entityType === 'player') {
        const player = getPlayerRecord(entityId);
        if (!player) return;
        if (player[PLAYER] === newName) {
            bootstrap.Modal.getInstance(document.getElementById('renameEntityModal'))?.hide();
            return;
        }
        if (!confirmDuplicatePlayerName(player.allianceId, newName, player.id)) return;
        renamePlayerRecord(entityId, newName);
        refreshProcessedPlayers();
        finishManagementAction(`Renamed player to ${getPlayerDisplayName(entityId)}.`);
    } else {
        const alliance = getAllianceRecord(entityId);
        if (!alliance) return;
        if (alliance.name === newName) {
            bootstrap.Modal.getInstance(document.getElementById('renameEntityModal'))?.hide();
            return;
        }
        if (!confirmDuplicateAllianceName(newName, entityId)) return;
        renameAllianceRecord(entityId, newName);
        finishManagementAction(`Renamed alliance to ${newName}.`);
    }
}

/**
 * Finds the first available slot for a player on a day/role.
 * @param {PlayerObject} player - Processed player object.
 * @param {number} day - Day number.
 * @param {string} role - 'ministers' or 'advisors'.
 * @param {Array<TimeRange>} slots - Time slots to search.
 * @returns {TimeRange|null} First available slot or null.
 */
function findFirstAvailableSlot(player, day, role, slots) {
    const takenStarts = new Set((schedulerData.assignments[day][role] || []).map(appointment => appointment.start));
    return slots.find(slot => !takenStarts.has(slot.start) && isSlotAvailable(player, slot.start, slot.end)) || null;
}

/**
 * Creates an appointment snapshot for a player and slot.
 * @param {PlayerObject} player - Processed player object.
 * @param {TimeRange} slot - Time slot.
 * @param {string|number} speedupsValue - Display speedups value.
 * @param {Object} [extraFields] - Additional appointment fields.
 * @returns {Appointment} Appointment object.
 */
function createPlayerAppointment(player, slot, speedupsValue, extraFields = {}) {
    return {
        start: slot.start,
        end: slot.end,
        playerId: player.id,
        speedups: speedupsValue,
        truegold: player[TRUEGOLD_PIECES],
        temperedTrueGold: player[TEMPERED_TRUEGOLD] || 0,
        trueGoldDust: player[TRUEGOLD_DUST] || 0,
        ...extraFields
    };
}

/**
 * Initializes tracking-map flags for a newly added processed player.
 * @param {PlayerObject} player - Processed player object.
 * @param {number} minDays - Minimum speedup days threshold.
 * @returns {void}
 */
function initializeAddedPlayerTracking(player, minDays) {
    if (player[CONSTRUCTION] + player[RESEARCH] >= minDays) {
        schedulerData.constructionAssignments[player.id] = false;
        schedulerData.researchAssignments[player.id] = false;
    }
    if (player[SOLDIER_TRAINING] >= minDays) {
        schedulerData.trainingAssignments[player.id] = false;
    }
}

/**
 * Attempts incremental construction scheduling for a newly added player.
 * @param {PlayerObject} player - Processed player object.
 * @param {number} minDays - Minimum speedup days threshold.
 * @param {number} constructDay - Construction king day.
 * @param {Array<TimeRange>} slots - Time slots.
 * @param {Array<{day: number, role: string, slotStr: string}>} assignmentsMade - Collector for made assignments.
 * @returns {void}
 */
function tryAssignAddedPlayerConstruction(player, minDays, constructDay, slots, assignmentsMade) {
    if (constructDay > schedulerData.currentDay && player[CONSTRUCTION] >= minDays && !schedulerData.constructionAssignments[player.id]) {
        const slot = findFirstAvailableSlot(player, constructDay, 'ministers', slots);
        if (slot) {
            schedulerData.assignments[constructDay].ministers.push(createPlayerAppointment(player, slot, `${Math.round(player[CONSTRUCTION])}`));
            schedulerData.constructionAssignments[player.id] = true;
            assignmentsMade.push({ day: constructDay, role: 'ministers', slotStr: `${slot.start}-${slot.end}` });
        }
    }
    if (!schedulerData.constructionAssignments[player.id]) {
        const fallbackDays = [1, 2, 5].filter(day => day !== constructDay && day > schedulerData.currentDay);
        for (const day of fallbackDays) {
            const slot = findFirstAvailableSlot(player, day, 'ministers', slots);
            if (slot) {
                schedulerData.assignments[day].ministers.push(createPlayerAppointment(player, slot, `${Math.round(player[CONSTRUCTION])}`));
                schedulerData.constructionAssignments[player.id] = true;
                assignmentsMade.push({ day: day, role: 'ministers', slotStr: `${slot.start}-${slot.end}` });
                break;
            }
        }
    }
}

/**
 * Attempts incremental research scheduling for a newly added player.
 * @param {PlayerObject} player - Processed player object.
 * @param {number} minDays - Minimum speedup days threshold.
 * @param {number} researchDay - Research king day.
 * @param {Array<TimeRange>} slots - Time slots.
 * @param {Array<{day: number, role: string, slotStr: string}>} assignmentsMade - Collector for made assignments.
 * @returns {void}
 */
function tryAssignAddedPlayerResearch(player, minDays, researchDay, slots, assignmentsMade) {
    if (!(researchDay > schedulerData.currentDay && player[RESEARCH] >= minDays && !schedulerData.researchAssignments[player.id])) return;
    const primarySlot = findFirstAvailableSlot(player, researchDay, 'ministers', slots);
    if (primarySlot) {
        schedulerData.assignments[researchDay].ministers.push(createPlayerAppointment(player, primarySlot, `${Math.round(player[RESEARCH])}`));
        schedulerData.researchAssignments[player.id] = true;
        assignmentsMade.push({ day: researchDay, role: 'ministers', slotStr: `${primarySlot.start}-${primarySlot.end}` });
        return;
    }
    const fallbackDays = [1, 2, 5].filter(day => day !== researchDay && day > schedulerData.currentDay);
    for (const day of fallbackDays) {
        const slot = findFirstAvailableSlot(player, day, 'ministers', slots);
        if (slot) {
            schedulerData.assignments[day].ministers.push(createPlayerAppointment(player, slot, `${Math.round(player[RESEARCH])}`));
            schedulerData.researchAssignments[player.id] = true;
            assignmentsMade.push({ day: day, role: 'ministers', slotStr: `${slot.start}-${slot.end}` });
            break;
        }
    }
}

/**
 * Attempts incremental Day 4 advisor (and overflow minister) scheduling for a newly added player.
 * @param {PlayerObject} player - Processed player object.
 * @param {number} minDays - Minimum speedup days threshold.
 * @param {Array<TimeRange>} slots - Time slots.
 * @param {Array<{day: number, role: string, slotStr: string}>} assignmentsMade - Collector for made assignments.
 * @returns {void}
 */
function tryAssignAddedPlayerAdvisor(player, minDays, slots, assignmentsMade) {
    if (!(4 > schedulerData.currentDay && player[SOLDIER_TRAINING] >= minDays && !schedulerData.trainingAssignments[player.id])) return;
    const advisorSlot = findFirstAvailableSlot(player, 4, 'advisors', slots);
    if (advisorSlot) {
        schedulerData.assignments[4].advisors.push(createPlayerAppointment(player, advisorSlot, Math.round(player[SOLDIER_TRAINING])));
        schedulerData.trainingAssignments[player.id] = true;
        assignmentsMade.push({ day: 4, role: 'advisors', slotStr: `${advisorSlot.start}-${advisorSlot.end}` });
        return;
    }
    if (schedulerData.generateDay4Ministers && !schedulerData.researchAssignments[player.id]) {
        const ministerSlot = findFirstAvailableSlot(player, 4, 'ministers', slots);
        if (ministerSlot) {
            schedulerData.assignments[4].ministers.push(createPlayerAppointment(player, ministerSlot, `${Math.round(player[CONSTRUCTION])} / ${Math.round(player[RESEARCH])}`));
            schedulerData.researchAssignments[player.id] = true;
            assignmentsMade.push({ day: 4, role: 'ministers', slotStr: `${ministerSlot.start}-${ministerSlot.end}` });
        }
    }
}

/**
 * Adds a processed player to every qualified waiting list plus the spillover list.
 * @param {PlayerObject} player - Processed player object.
 * @param {number} minDays - Minimum speedup days threshold.
 * @returns {void}
 */
function addPlayerToQualifiedWaitingLists(player, minDays) {
    const waitingPlayer = createWaitingPlayerRecord(player);
    if (player[CONSTRUCTION] >= minDays) {
        schedulerData.waitingLists[schedulerData.constructionKingDay].push({ ...waitingPlayer });
    }
    if (player[RESEARCH] >= minDays) {
        schedulerData.waitingLists[schedulerData.researchKingDay].push({ ...waitingPlayer });
    }
    if (player[SOLDIER_TRAINING] >= minDays) {
        schedulerData.waitingLists[4].push({ ...waitingPlayer });
    }
    const spilloverDay = [1, 2, 5].find(day => day !== schedulerData.constructionKingDay && day !== schedulerData.researchKingDay);
    schedulerData.waitingLists[spilloverDay].push({ ...waitingPlayer });
}

/**
 * Schedules a newly added processed player incrementally and finalizes the action.
 * @param {PlayerObject} player - Processed player object.
 * @returns {void}
 */
function scheduleAddedPlayerIncrementally(player) {
    const minDays = schedulerData.minDays;
    const constructDay = parseInt(document.getElementById('constructionKingDay').value) || 1;
    const researchDay = parseInt(document.getElementById('researchKingDay').value) || 2;
    const slots = generateTimeSlots();
    initializeAddedPlayerTracking(player, minDays);
    const isMinisterQualified = (player[CONSTRUCTION] + player[RESEARCH]) >= minDays;
    const isAdvisorQualified = player[SOLDIER_TRAINING] >= minDays;
    if (!isMinisterQualified && !isAdvisorQualified) {
        schedulerData.filteredOutPlayerIds.push(player.id);
        finishManagementAction('Player added but filtered out due to insufficient speedup days.');
        return;
    }
    /** @type {Array<{day: number, role: string, slotStr: string}>} */
    const assignmentsMade = [];
    tryAssignAddedPlayerConstruction(player, minDays, constructDay, slots, assignmentsMade);
    tryAssignAddedPlayerResearch(player, minDays, researchDay, slots, assignmentsMade);
    tryAssignAddedPlayerAdvisor(player, minDays, slots, assignmentsMade);
    if (assignmentsMade.length === 0) {
        addPlayerToQualifiedWaitingLists(player, minDays);
        finishManagementAction('Player added to Waiting Lists (no slots found).');
        return;
    }
    const assignmentStrings = assignmentsMade.map(assignment => {
        const roleName = assignment.role === 'ministers' ? 'Chief Minister' : 'Noble Advisor';
        return `Day ${assignment.day} ${roleName} (${assignment.slotStr})`;
    });
    finishManagementAction(`Player added. Assigned: ${assignmentStrings.join(', ')}.`);
}

/**
 * Handles the "Add Player" form submission.
 * Parses input, filters, and attempts to find slots.
 * Updates UI and notifies the user.
 * @returns {void}
 */
function submitAddPlayer() {
    const { formData, rawFields } = readPlayerFormFields();
    const selection = validatePlayerFormInput(formData, rawFields);
    if (!selection) return;
    if (selection.allianceId && findDuplicatePlayer(selection.allianceId, rawFields[PLAYER], null)) {
        if (!confirmDuplicatePlayerName(selection.allianceId, rawFields[PLAYER], null)) return;
    }
    const allianceId = selection.allianceId || createAllianceRecord(selection.allianceName);
    const playerRecord = createPlayerRecord(rawFields, allianceId);
    insertPlayerRecord(playerRecord);
    refreshProcessedPlayers();
    const processedPlayer = getProcessedPlayerById(playerRecord.id);
    scheduleAddedPlayerIncrementally(processedPlayer);
}

/**
 * Common finish steps for management actions: save, render, notify, close modals.
 * @param {string} message - Notification message.
 * @returns {Promise<void>}
 */
async function finishManagementAction(message) {
    // Sort assignments before rendering
    [1, 2, 3, 4, 5].forEach(day => {
        schedulerData.assignments[day].ministers.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
        schedulerData.assignments[day].advisors.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
    });

    try {
        await saveCurrentSchedulerData();
    } catch (e) {
        console.error("Save failed", e);
        addError("Failed to save scheduler data. Please check browser storage permissions.");
    }
    renderUI(schedulerData);
    
    // Close modals
    // @ts-ignore
    bootstrap.Modal.getInstance(document.getElementById('addPlayerModal'))?.hide();
    // @ts-ignore
    bootstrap.Modal.getInstance(document.getElementById('assignmentModal'))?.hide();
    // @ts-ignore
    bootstrap.Modal.getInstance(document.getElementById('removeUserModal'))?.hide();
    // @ts-ignore
    bootstrap.Modal.getInstance(document.getElementById('renameEntityModal'))?.hide();
    
    showManagementNotification(message, 'alert alert-success alert-dismissible fade show');
}

/**
 * Opens the edit player modal pre-populated with player data.
 * @param {string} playerId - Player ID.
 * @returns {void}
 */
function openEditPlayerModal(playerId) {
    const rawPlayer = getPlayerRecord(playerId);
    if (!rawPlayer) {
        console.error('Player not found:', playerId);
        return;
    }

    const modal = document.getElementById('addPlayerModal');
    modal.setAttribute('data-edit-player-id', playerId);

    document.querySelector('#addPlayerModal .modal-title').textContent = 'Edit Player';
    const submitBtn = document.querySelector('#addPlayerModal .btn-primary');
    submitBtn.textContent = 'Save Changes';
    submitBtn.onclick = submitEditPlayer;

    const form = document.getElementById('addPlayerForm');
    form.reset();
    populateAllianceSelect(rawPlayer.allianceId);
    form.player.value = rawPlayer[PLAYER];
    form.generalSpeedups.value = rawPlayer[GENERAL_SPEEDUPS];
    form.soldierTraining.value = rawPlayer[SOLDIER_TRAINING];
    form.construction.value = rawPlayer[CONSTRUCTION];
    form.research.value = rawPlayer[RESEARCH];
    form.truegoldPieces.value = rawPlayer[TRUEGOLD_PIECES];
    form.temperedTrueGold.value = rawPlayer[TEMPERED_TRUEGOLD] || 0;
    form.trueGoldDust.value = rawPlayer[TRUEGOLD_DUST] || 0;
    form.timeSlotStartUtc.value = rawPlayer[TIME_SLOT_START_UTC] || '';
    form.timeSlotEndUtc.value = rawPlayer[TIME_SLOT_END_UTC] || '';
    form.allTimes.value = rawPlayer[ALL_TIMES] || '';

    const usedFor = rawPlayer[GENERAL_USED_FOR] || '';
    const categories = usedFor.split(',').map(category => category.trim());
    form.useSoldierTraining.checked = categories.includes('Soldier Training');
    form.useConstruction.checked = categories.includes('Construction');
    form.useResearch.checked = categories.includes('Research');

    new bootstrap.Modal(modal).show();
}

/**
 * Handles the "Edit Player" form submission.
 * Updates player data without triggering rescheduling.
 * @returns {void}
 */
function submitEditPlayer() {
    const modal = document.getElementById('addPlayerModal');
    const playerId = modal.getAttribute('data-edit-player-id');
    if (!getPlayerRecord(playerId)) return;
    const { formData, rawFields } = readPlayerFormFields();
    const selection = validatePlayerFormInput(formData, rawFields);
    if (!selection) return;
    if (selection.allianceId && findDuplicatePlayer(selection.allianceId, rawFields[PLAYER], playerId)) {
        if (!confirmDuplicatePlayerName(selection.allianceId, rawFields[PLAYER], playerId)) return;
    }
    const allianceId = selection.allianceId || createAllianceRecord(selection.allianceName);
    updatePlayerRecord(playerId, rawFields, allianceId);
    refreshProcessedPlayers();
    finishManagementAction('Player saved successfully.');
}

/**
 * Removes a user entirely from the system.
 * @returns {void}
 */
function openRemoveUserModal() {
    const select = document.getElementById('removeUserSelect');
    select.innerHTML = '';
    
    // Populate with all players sorted
    const allPlayers = getAllPlayers().sort((a, b) => 
        `${getAllianceName(a.allianceId)}${a[PLAYER]}`.localeCompare(`${getAllianceName(b.allianceId)}${b[PLAYER]}`)
    );
    
    allPlayers.forEach(player => {
        const option = document.createElement('option');
        option.value = player.id;
        option.textContent = getPlayerDisplayName(player.id);
        select.appendChild(option);
    });
    
    // @ts-ignore
    new bootstrap.Modal(document.getElementById('removeUserModal')).show();
}

/**
 * Removes the selected player and all references to them.
 * @returns {void}
 */
function submitRemoveUser() {
    const select = document.getElementById('removeUserSelect');
    // @ts-ignore
    const idToRemove = select.value;
    if (!idToRemove) return;
    if (deletePlayerRecord(idToRemove)) {
        refreshProcessedPlayers();
        finishManagementAction("User removed successfully.");
    }
}

// --- Assignment/Reassignment Logic ---

/**
 * @typedef {Object} ReassignTarget
 * @property {string|null} playerId - Selected player ID, or null.
 * @property {number} [day] - Target day when reassigning.
 * @property {string} [role] - Target role when reassigning.
 * @property {string} [existingSlotStart] - Existing slot start time.
 * @property {string} [existingSlotEnd] - Existing slot end time.
 */

/** @type {ReassignTarget|null} */
let currentReassignTarget = null;

/**
 * Opens the assignment modal.
 * @param {string|null} playerId - Player ID, or null when picking a player.
 * @param {Object} [existing] - If reassigning, details of the current slot.
 *                             May include slotStart/slotEnd for empty slot assignment.
 * @returns {void}
 */
function openAssignmentModal(playerId = null, existing = null) {
    currentReassignTarget = existing ? { ...existing, playerId } : { playerId };

    let title;
    if (playerId) {
        const displayName = getPlayerDisplayName(playerId);
        title = existing && existing.existingSlotStart ? `Reassign ${displayName}` : `Assign ${displayName}`;
    } else if (existing && existing.slotStart) {
        title = `Assign to ${existing.slotStart}–${existing.slotEnd}`;
    } else {
        title = 'Assign';
    }
    document.getElementById('assignmentModalTitle').textContent = title;

    // Set day/role selects to match the target slot
    if (existing && existing.day) {
        document.getElementById('assignDaySelect').value = existing.day;
    }
    if (existing && existing.role) {
        document.getElementById('assignRoleSelect').value = existing.role;
    }

    // Show player dropdown if no player pre-selected, otherwise show slots
    const playerSelectContainer = document.getElementById('playerSelectContainer');
    const slotsSection = document.getElementById('slotsSection');

    if (playerId) {
        // Player is pre-selected (reassign), hide player dropdown
        playerSelectContainer.style.display = 'none';
        slotsSection.style.display = 'block';
        updateAssignmentSlots();
    } else {
        // No player pre-selected (empty slot assignment), show player dropdown
        playerSelectContainer.style.display = 'block';
        slotsSection.style.display = 'none';
        populatePlayerSelect();
    }

    // @ts-ignore
    new bootstrap.Modal(document.getElementById('assignmentModal')).show();
}

/**
 * Populates the player dropdown with eligible players.
 * @returns {void}
 */
function populatePlayerSelect() {
    const playerSelect = document.getElementById('assignPlayerSelect');
    playerSelect.innerHTML = '<option value="">-- Select a player --</option>';

    const day = parseInt(document.getElementById('assignDaySelect').value);
    const role = document.getElementById('assignRoleSelect').value;

    // Filter qualified players
    const qualifiedPlayers = schedulerData.processedPlayers.filter(p => {
        let qualified = false;
        if (role === 'ministers') {
            if ((p?.[CONSTRUCTION] ?? 0) + (p?.[RESEARCH] ?? 0) >= schedulerData.minDays) qualified = true;
            if (day === 4 && (p?.[SOLDIER_TRAINING] ?? 0) >= schedulerData.minDays) qualified = true;
        } else {
            if ((p?.[SOLDIER_TRAINING] ?? 0) >= schedulerData.minDays) qualified = true;
        }
        return qualified;
    });

    // Sort by alliance, then by player name (case-insensitive, locale-aware)
    qualifiedPlayers.sort((a, b) => {
        const allianceCompare = getAllianceName(a.allianceId).localeCompare(getAllianceName(b.allianceId), undefined, { sensitivity: 'base' });
        if (allianceCompare !== 0) return allianceCompare;
        return (a?.[PLAYER] ?? '').localeCompare(b?.[PLAYER] ?? '', undefined, { sensitivity: 'base' });
    });

    // Populate dropdown
    qualifiedPlayers.forEach(p => {
        const option = document.createElement('option');
        option.value = p.id;
        option.textContent = getPlayerDisplayName(p.id);
        playerSelect.appendChild(option);
    });
}

/**
 * Called when a player is selected from the dropdown for assignment.
 * @returns {void}
 */
function onPlayerSelectedForAssignment() {
    const playerSelect = document.getElementById('assignPlayerSelect');
    const value = playerSelect.value;

    if (value) {
        currentReassignTarget.playerId = value;
        document.getElementById('slotsSection').style.display = 'block';
        updateAssignmentSlots();
    } else {
        currentReassignTarget.playerId = null;
        document.getElementById('slotsSection').style.display = 'none';
    }
}

/**
 * Opens the messages modal for a given day and role.
 * @param {number} day - Day number (1-5)
 * @param {string} role - 'ministers' or 'advisors'
 */
function openMessagesModal(day, role) {
    const titleText = `Day ${day} ${role === 'ministers' ? 'Chief Minister' : 'Noble Advisor'} Messages`;
    document.getElementById('messagesModalTitle').textContent = titleText;

    const content = document.getElementById('messagesContent');
    content.innerHTML = '';

    const assignments = schedulerData.assignments[day][role];
    if (assignments.length === 0) {
        content.innerHTML = '<p>No assignments to display.</p>';
        // @ts-ignore
        new bootstrap.Modal(document.getElementById('messagesModal')).show();
        return;
    }

    // Build list of "[Alliance]Player" strings
    const lines = assignments.map(formatAppointmentLine);

    // Group into blocks <500 chars and max 10 lines
    const blocks = [];
    let currentBlock = '';
    let currentBlockLineCount = 0;
    lines.forEach(line => {
        const lineWithNewline = line + '\n';
        const wouldExceedLineLimit = (currentBlockLineCount + 1) > 10;
        const wouldExceedCharLimit = (currentBlock.length + lineWithNewline.length) > 499;
        if (currentBlock.length > 0 && (wouldExceedLineLimit || wouldExceedCharLimit)) {
            blocks.push(currentBlock.trimEnd());
            currentBlock = lineWithNewline;
            currentBlockLineCount = 1;
        } else if (currentBlock.length === 0 && wouldExceedCharLimit) {
            currentBlock = lineWithNewline;
            currentBlockLineCount = 1;
        } else {
            currentBlock += lineWithNewline;
            currentBlockLineCount++;
        }
    });
    if (currentBlock.length > 0) {
        blocks.push(currentBlock.trimEnd());
    }

    // Create divs for each block
    blocks.forEach(block => {
        const blockDiv = document.createElement('div');
        blockDiv.className = 'border p-3 mb-3';
        const rowDiv = document.createElement('div');
        rowDiv.className = 'row';
        const preCol = document.createElement('div');
        preCol.className = 'col';
        const pre = document.createElement('pre');
        pre.textContent = block.replace(/\n/g, '\n'); // Ensure newlines
        preCol.appendChild(pre);
        const btnCol = document.createElement('div');
        btnCol.className = 'col-auto text-end d-flex align-items-start';
        const copyBtn = document.createElement('button');
        copyBtn.className = 'btn btn-sm';
        copyBtn.innerHTML = '📋';
        copyBtn.onclick = () => copyToClipboard(block);
        btnCol.appendChild(copyBtn);
        rowDiv.appendChild(preCol);
        rowDiv.appendChild(btnCol);
        blockDiv.appendChild(rowDiv);
        content.appendChild(blockDiv);
    });

    // @ts-ignore
    new bootstrap.Modal(document.getElementById('messagesModal')).show();
}

/**
 * Copies text to the clipboard using the async Clipboard API when available,
 * falling back to the legacy execCommand textarea method otherwise.
 * @param {string} text - The text to copy to the clipboard.
 */
function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(function() {
            copyTextViaExecCommand(text);
        });
        return;
    }
    copyTextViaExecCommand(text);
}

/**
 * Copies text via a temporary textarea and document.execCommand('copy').
 * Fallback for environments where the async Clipboard API is unavailable.
 * @param {string} text - The text to copy to the clipboard.
 */
function copyTextViaExecCommand(text) {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.opacity = '0';
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
        const copied = document.execCommand('copy');
        if (!copied) {
            alert('Copy failed: the browser did not allow copying.');
        }
    } catch (error) {
        alert('Copy failed: ' + error.message);
    }
    document.body.removeChild(textArea);
}

/**
 * Updates the list of available slots in the modal based on selected day/role.
 */
function updateAssignmentSlots() {
    // @ts-ignore
    const day = parseInt(document.getElementById('assignDaySelect').value);
    // @ts-ignore
    const role = document.getElementById('assignRoleSelect').value; // 'ministers' or 'advisors'
    const container = document.getElementById('assignmentSlotsContainer');
    container.innerHTML = '';

    // Get target player object
    const playerObj = getProcessedPlayerById(currentReassignTarget.playerId);

    if (!playerObj) {
        container.innerHTML = '<div class="p-3 text-muted">Select a player to see available slots.</div>';
        return;
    }

    // Get taken slots
    const currentAssignments = schedulerData.assignments[day][role];
    const takenStarts = new Set(currentAssignments.map(a => a.start));
    
    // Determine qualification check
    let qualified = false;
    if (role === 'ministers') {
        // Any minister slot requires minister qualification OR it's Day 4 overflow (which counts as advisor)
        // BUT strict qualification: 
        if ((playerObj[CONSTRUCTION] + playerObj[RESEARCH]) >= schedulerData.minDays) qualified = true;
        // Exception: Day 4 Minister slot can be used by Advisor qualified players as overflow
        if (day === 4 && playerObj[SOLDIER_TRAINING] >= schedulerData.minDays) qualified = true; 
    } else {
        if (playerObj[SOLDIER_TRAINING] >= schedulerData.minDays) qualified = true;
    }
    
    if (!qualified) {
        container.innerHTML = '<div class="alert alert-warning">Player does not meet minimum speedup days for this role/day configuration.</div>';
        return;
    }

    const slots = generateTimeSlots();
    const showAllSlotsToggle = document.getElementById('showAllSlotsToggle');
    const showAllSlots = showAllSlotsToggle.checked;

    slots.forEach(slot => {
        if (takenStarts.has(slot.start)) return; // Slot taken

        // Check player availability only if NOT showing all slots
        if (!showAllSlots) {
            if (!isSlotAvailable(playerObj, slot.start, slot.end)) return; // Player busy (time conflict)
        }
        
        // Create List Item
        const item = document.createElement('button');
        item.className = 'list-group-item list-group-item-action';
        
        // Highlight if "preferred" (matches availableTimeRanges explicitly)
        // isSlotAvailable returns true if they fit. To "green" it, we can check if it falls inside a specific range 
        // vs just the overall window. But isSlotAvailable already does logic. 
        // Let's assume green if it fits one of their specific ranges if they have any.
        // @ts-ignore
        if (playerObj.availableTimeRanges.length > 0) {
            // Re-use logic: isSlotAvailable logic implies it fits. 
            item.classList.add('list-group-item-success');
        }
        
        item.textContent = `${slot.start} - ${slot.end}`;
        item.onclick = () => performAssignment(day, role, slot.start, slot.end);
        container.appendChild(item);
    });
    
    if (container.children.length === 0) {
        container.innerHTML = '<div class="p-3 text-muted">No available slots found.</div>';
    }
}

/**
 * Executes the assignment selected from the modal.
 */
function performAssignment(day, role, start, end) {
    const playerId = currentReassignTarget.playerId;
    const playerObj = getProcessedPlayerById(playerId);
    if (!playerObj) return;

    // 1. Remove any existing assignment for this player on this day (both roles)
    schedulerData.assignments[day].ministers = schedulerData.assignments[day].ministers.filter(
        appointment => appointment.playerId !== playerId
    );
    schedulerData.assignments[day].advisors = schedulerData.assignments[day].advisors.filter(
        appointment => appointment.playerId !== playerId
    );

    // 2. If Reassigning within same day, remove old assignment from its old slot
    if (currentReassignTarget.existingSlotStart) {
        const oldDay = currentReassignTarget.day;
        const oldRole = currentReassignTarget.role;
        if (oldDay !== day || oldRole !== role) {
            schedulerData.assignments[oldDay][oldRole] = schedulerData.assignments[oldDay][oldRole].filter(
                appointment => !(appointment.start === currentReassignTarget.existingSlotStart && appointment.playerId === playerId)
            );
        }
    } 
    // If Assigning from list, remove from waiting lists/filtered
    else {
        Object.keys(schedulerData.waitingLists).forEach(dayKey => {
            schedulerData.waitingLists[dayKey] = schedulerData.waitingLists[dayKey].filter(waitingPlayer => waitingPlayer.playerId !== playerId);
        });
        schedulerData.filteredOutPlayerIds = schedulerData.filteredOutPlayerIds.filter(id => id !== playerId);
    }

    // 3. Add new assignment - speedups based on day type, not role
    const dayRole = getDayRole(day);
    let speedupsDisplay;
    if (dayRole === 'construction') {
        speedupsDisplay = Math.round(playerObj[CONSTRUCTION]);
    } else if (dayRole === 'research') {
        speedupsDisplay = Math.round(playerObj[RESEARCH]);
    } else if (dayRole === 'training') {
        speedupsDisplay = Math.round(playerObj[SOLDIER_TRAINING]);
    } else {
        speedupsDisplay = `${Math.round(playerObj[CONSTRUCTION])} / ${Math.round(playerObj[RESEARCH])} / ${Math.round(playerObj[SOLDIER_TRAINING])}`;
    }
    
    const newAssignment = {
        start: start,
        end: end,
        playerId: playerId,
        speedups: speedupsDisplay,
        truegold: playerObj[TRUEGOLD_PIECES],
        temperedTrueGold: playerObj[TEMPERED_TRUEGOLD] || 0,
        trueGoldDust: playerObj[TRUEGOLD_DUST] || 0
    };
    schedulerData.assignments[day][role].push(newAssignment);
    
    // 4. Update Tracking
    const targetId = playerId;
    const constructDay = schedulerData.constructionKingDay;
    const researchDay = schedulerData.researchKingDay;

    if (day === 3 && role === 'ministers') {
        schedulerData.constructionAssignments[targetId] = true;
        schedulerData.researchAssignments[targetId] = true;
        schedulerData.trainingAssignments[targetId] = true;
    } else if (day === constructDay && role === 'ministers') {
        schedulerData.constructionAssignments[targetId] = true;
    } else if ((day === researchDay || day === 4) && role === 'ministers') {
        schedulerData.researchAssignments[targetId] = true;
    } else if (day === 4 && role === 'advisors') {
        schedulerData.trainingAssignments[targetId] = true;
    } else {
        // Fallback for non-king days (1, 2, 5) if they aren't covered above
        // If assigned to a minister role, assume construction or research?
        // Let's set construction if it's available, otherwise research.
        // Or better: don't set a specific purpose flag if it's "generic", but wait...
        // The prompt implies strict purpose mapping.
        // If I assign to Day 5 and it's not a king day, it's still a minister slot.
        // Users might use it for construction or research. 
        // Let's check which flag is false and set it?
        if (!schedulerData.constructionAssignments[targetId]) {
             schedulerData.constructionAssignments[targetId] = true;
        } else {
             schedulerData.researchAssignments[targetId] = true;
        }
    }

    finishManagementAction(`Assigned ${getPlayerDisplayName(playerId)} to Day ${day} ${role === 'ministers' ? 'Chief Minister' : 'Noble Advisor'} (${start}-${end}).`);
}

/**
 * @typedef {Object} SlotAssignTarget
 * @property {number} day - Target day number.
 * @property {string} role - Target role ('ministers' or 'advisors').
 * @property {string} slotStart - Slot start time.
 * @property {string} slotEnd - Slot end time.
 */

/** @type {SlotAssignTarget|null} */
let currentSlotAssignTarget = null;

/**
 * Opens the slot assignment modal for selecting a player to assign to an empty slot.
 * @param {number} day - Day number.
 * @param {string} role - Role ('ministers' or 'advisors').
 * @param {string} slotStart - Slot start time.
 * @param {string} slotEnd - Slot end time.
 */
function openSlotAssignModal(day, role, slotStart, slotEnd) {
    currentSlotAssignTarget = { day, role, slotStart, slotEnd };
    
    const roleLabel = role === 'ministers' ? 'Chief Minister' : 'Noble Advisor';
    const title = `Assign to Day ${day} (${roleLabel}) - ${slotStart}–${slotEnd}`;
    document.getElementById('slotAssignModalTitle').textContent = title;
    document.getElementById('slotAssignFilterInput').value = '';
    
    populateSlotAssignPlayerList();
    
    // @ts-ignore
    new bootstrap.Modal(document.getElementById('slotAssignModal')).show();
}

/**
 * Gets lowercase search text for a player in the slot assignment filter.
 * @param {PlayerObject} player - Processed player object.
 * @returns {string} Lowercase searchable alliance and player names.
 */
function getSlotAssignPlayerSearchText(player) {
    return `${getAllianceName(player.allianceId)} ${player[PLAYER]}`.toLowerCase();
}

/**
 * Checks whether a player meets the minimum-days qualification for a slot assignment.
 * @param {PlayerObject} player - Processed player object.
 * @param {number} day - Target day number.
 * @param {string} role - Target role ('ministers' or 'advisors').
 * @returns {boolean} True if qualified.
 */
function isSlotAssignPlayerQualified(player, day, role) {
    if (role === 'ministers') {
        if ((player?.[CONSTRUCTION] ?? 0) + (player?.[RESEARCH] ?? 0) >= schedulerData.minDays) return true;
        return day === 4 && (player?.[SOLDIER_TRAINING] ?? 0) >= schedulerData.minDays;
    }
    return (player?.[SOLDIER_TRAINING] ?? 0) >= schedulerData.minDays;
}

/**
 * Checks whether a player's available time ranges cover the target slot.
 * @param {PlayerObject} player - Processed player object.
 * @param {string} slotStart - Slot start time.
 * @param {string} slotEnd - Slot end time.
 * @returns {boolean} True if available.
 */
function isSlotAssignPlayerAvailable(player, slotStart, slotEnd) {
    if (!player.availableTimeRanges || player.availableTimeRanges.length === 0) return false;
    const slotStartMinutes = timeToMinutes(slotStart);
    const slotEndMinutes = timeToMinutes(slotEnd);
    return player.availableTimeRanges.some(range => {
        const rangeStart = timeToMinutes(range.start);
        const rangeEnd = timeToMinutes(range.end);
        return slotStartMinutes >= rangeStart && slotEndMinutes <= rangeEnd;
    });
}

/**
 * Checks whether a player is already assigned on the target day.
 * @param {string} playerId - Player ID.
 * @param {number} day - Target day number.
 * @returns {boolean} True if already assigned as minister or advisor that day.
 */
function isSlotAssignPlayerAssigned(playerId, day) {
    return schedulerData.assignments[day].ministers.some(appointment => appointment.playerId === playerId) ||
        schedulerData.assignments[day].advisors.some(appointment => appointment.playerId === playerId);
}

/**
 * Clears the slot assignment player filter and refreshes the list.
 * @returns {void}
 */
function clearSlotAssignFilter() {
    const filterInput = document.getElementById('slotAssignFilterInput');
    if (!filterInput) return;
    filterInput.value = '';
    populateSlotAssignPlayerList();
    filterInput.focus();
}

/**
 * Populates the player list in the slot assignment modal based on current filters.
 * @returns {void}
 */
function populateSlotAssignPlayerList() {
    if (!currentSlotAssignTarget) return;
    
    const { day, role, slotStart, slotEnd } = currentSlotAssignTarget;
    const container = document.getElementById('slotAssignPlayerList');
    const availableOnly = document.getElementById('slotAssignAvailableOnly').checked;
    const excludeAssigned = document.getElementById('slotAssignExcludeAssigned').checked;
    const filterInput = document.getElementById('slotAssignFilterInput');
    const filterText = (filterInput ? filterInput.value : '').trim().toLowerCase();
    
    container.innerHTML = '';
    
    const qualifiedPlayers = schedulerData.processedPlayers.filter(player => {
        if (!isSlotAssignPlayerQualified(player, day, role)) return false;
        if (availableOnly && !isSlotAssignPlayerAvailable(player, slotStart, slotEnd)) return false;
        if (excludeAssigned && isSlotAssignPlayerAssigned(player.id, day)) return false;
        if (filterText && !getSlotAssignPlayerSearchText(player).includes(filterText)) return false;
        return true;
    });
    
    // Sort by alliance, then by player name (case-insensitive, locale-aware)
    qualifiedPlayers.sort((a, b) => {
        const allianceCompare = getAllianceName(a.allianceId).localeCompare(getAllianceName(b.allianceId), undefined, { sensitivity: 'base' });
        if (allianceCompare !== 0) return allianceCompare;
        return (a?.[PLAYER] ?? '').localeCompare(b?.[PLAYER] ?? '', undefined, { sensitivity: 'base' });
    });
    
    if (qualifiedPlayers.length === 0) {
        container.innerHTML = '<div class="p-3 text-muted">No qualified players match the current filters.</div>';
        return;
    }
    
    qualifiedPlayers.forEach(p => {
        const item = document.createElement('button');
        item.className = 'list-group-item list-group-item-action';
        item.textContent = `${getPlayerDisplayName(p.id)} - ${formatPlayerSpeedups(p)}`;
        item.onclick = () => performSlotAssign(p.id);
        container.appendChild(item);
    });
}

/**
 * Performs the slot assignment - assigns the player directly to the slot.
 * @param {string} playerId - Player ID.
 * @returns {void}
 */
function performSlotAssign(playerId) {
    if (!currentSlotAssignTarget) return;
    
    const { day, role, slotStart, slotEnd } = currentSlotAssignTarget;
    const playerObj = getProcessedPlayerById(playerId);
    
    if (!playerObj) return;
    
    // Remove any existing assignment for this player on this day (both roles)
    schedulerData.assignments[day].ministers = schedulerData.assignments[day].ministers.filter(
        appointment => appointment.playerId !== playerId
    );
    schedulerData.assignments[day].advisors = schedulerData.assignments[day].advisors.filter(
        appointment => appointment.playerId !== playerId
    );
    
    // Calculate speedups based on day type
    const dayRole = getDayRole(day);
    let speedupsDisplay;
    if (dayRole === 'construction') {
        speedupsDisplay = Math.round(playerObj[CONSTRUCTION]);
    } else if (dayRole === 'research') {
        speedupsDisplay = Math.round(playerObj[RESEARCH]);
    } else if (dayRole === 'training') {
        speedupsDisplay = Math.round(playerObj[SOLDIER_TRAINING]);
    } else {
        speedupsDisplay = `${Math.round(playerObj[CONSTRUCTION])} / ${Math.round(playerObj[RESEARCH])} / ${Math.round(playerObj[SOLDIER_TRAINING])}`;
    }
    
    // Add new assignment
    const newAssignment = {
        start: slotStart,
        end: slotEnd,
        playerId: playerId,
        speedups: speedupsDisplay,
        truegold: playerObj[TRUEGOLD_PIECES],
        temperedTrueGold: playerObj[TEMPERED_TRUEGOLD] || 0,
        trueGoldDust: playerObj[TRUEGOLD_DUST] || 0
    };
    schedulerData.assignments[day][role].push(newAssignment);
    
    // Update tracking flags
    const targetId = playerId;
    const constructDay = schedulerData.constructionKingDay;
    const researchDay = schedulerData.researchKingDay;
    
    if (day === constructDay && role === 'ministers') {
        schedulerData.constructionAssignments[targetId] = true;
    } else if ((day === researchDay || day === 4) && role === 'ministers') {
        schedulerData.researchAssignments[targetId] = true;
    } else if (day === 4 && role === 'advisors') {
        schedulerData.trainingAssignments[targetId] = true;
    } else {
        if (!schedulerData.constructionAssignments[targetId]) {
            schedulerData.constructionAssignments[targetId] = true;
        } else {
            schedulerData.researchAssignments[targetId] = true;
        }
    }
    
    // Close modal and refresh
    bootstrap.Modal.getInstance(document.getElementById('slotAssignModal')).hide();
    currentSlotAssignTarget = null;
    
    const roleLabel = role === 'ministers' ? 'Chief Minister' : 'Noble Advisor';
    finishManagementAction(`Assigned ${getPlayerDisplayName(playerId)} to Day ${day} ${roleLabel} (${slotStart}–${slotEnd}).`);
}

/**
 * Unassigns a player from a specific slot.
 * @param {number} day - Day number.
 * @param {string} role - 'ministers' or 'advisors'.
 * @param {string} start - Slot start time.
 * @param {string} playerId - Player ID.
 * @returns {void}
 */
function removeAssignment(day, role, start, playerId) {
    // Remove from array
    schedulerData.assignments[day][role] = schedulerData.assignments[day][role].filter(
        appointment => !(appointment.start === start && appointment.playerId === playerId)
    );
    
    // We don't necessarily reset the 'ministerAssigned' flag because they might have other slots?
    // Current logic enforces 1 slot per role type generally. 
    // Checking if they have other slots of this type is safer.
    
    const id = playerId;
    const constructDay = schedulerData.constructionKingDay;
    const researchDay = schedulerData.researchKingDay;

    // Helper to check assignment
    const hasAssig = (d, r) => schedulerData.assignments[d] && schedulerData.assignments[d][r].some(appointment => appointment.playerId === playerId);

    const hasDay3 = hasAssig(3, 'ministers');
    const hasDay4Minister = hasAssig(4, 'ministers');
    const hasDay4Advisor = hasAssig(4, 'advisors');
    const hasConstructKing = hasAssig(constructDay, 'ministers');
    const hasResearchKing = hasAssig(researchDay, 'ministers');

    // Base flags
    let isConstr = hasConstructKing || hasDay3;
    let isRes = hasResearchKing || hasDay4Minister || hasDay3;
    let isTrain = hasDay4Advisor || hasDay3;

    // Handle "Other" days (1, 2, 5 non-king)
    // Iterate them to mimic allocation logic
    const otherDays = [1, 2, 5].filter(d => d !== constructDay && d !== researchDay);
    otherDays.forEach(d => {
        if (hasAssig(d, 'ministers')) {
            if (!isConstr) isConstr = true;
            else isRes = true;
        }
    });

    schedulerData.constructionAssignments[id] = isConstr;
    schedulerData.researchAssignments[id] = isRes;
    schedulerData.trainingAssignments[id] = isTrain;

    // Add back to waiting list if completely unassigned?
    // Check if any assignment remains
    const hasAny = isConstr || isRes || isTrain;

    if (!hasAny) {
        // Re-construct waiting entry and add to all qualifying waiting lists
        const p = getProcessedPlayerById(playerId);
        if (p) {
            addPlayerToQualifiedWaitingLists(p, schedulerData.minDays);
        }
    }

    finishManagementAction(`Removed assignment for ${getPlayerDisplayName(playerId)}.`);
}