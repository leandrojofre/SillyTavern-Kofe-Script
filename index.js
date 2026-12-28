import { commonEnumProviders, enumIcons } from "../../../slash-commands/SlashCommandCommonEnumsProvider.js";
import { newWorldInfoEntryDefinition, newWorldInfoEntryTemplate, world_info_logic, world_info_position, world_names, worldInfoCache } from "../../../world-info.js";
import { enumTypes, SlashCommandEnumValue } from "../../../slash-commands/SlashCommandEnumValue.js";
import { SlashCommandClosure } from "../../../slash-commands/SlashCommandClosure.js";
import { SlashCommandExecutor } from "../../../slash-commands/SlashCommandExecutor.js";
import { SlashCommandBreakController } from "/scripts/slash-commands/SlashCommandBreakController.js";

import { natsort } from "./public/bundle.min.js";

/** @typedef {KofeScript.ExtensionSettings} ExtensionSettings */
/** @typedef {KofeScript.HTMLTemplateGetOptions} HTMLTemplateGetOptions */
/** @typedef {KofeScript.WIEntry} WIEntry */
/** @typedef {KofeScript.NamedArguments} NamedArguments */
/** @typedef {KofeScript.NamedArgumentsCapture} NamedArgumentsCapture */
/** @typedef {KofeScript.NamedArgumentAssignment} NamedArgumentAssignment */

// * MARK:Extension variables

const context = () => SillyTavern.getContext();

const {
    saveSettingsDebounced,
    variables,
    extensionSettings: extension_settings,
    ARGUMENT_TYPE,
    powerUserSettings,
    eventTypes,
    eventSource,
    saveChat,
    loadWorldInfo,
    t,
    SlashCommandArgument,
    SlashCommandNamedArgument,
    SlashCommand,
    SlashCommandParser,
    substituteParams,
} = context();

const {
    local: localVariables,
    global: globalVariables
} = variables;

const {
    yaml,
} = SillyTavern.libs;

const extensionName = 'Kofe-Script';
const extensionFullName = `SillyTavern-${extensionName}`;
const metadataName = extensionName.toLowerCase().replaceAll('-', '_');
const htmlSuffix = extensionName.toLowerCase();
const extensionFolderPath = `scripts/extensions/third-party/${extensionFullName}`;

/**
 * @enum {['string', 'object']}
 */
const getIndexValidTypes = [
    'string',
    'object'
]

/** @type {ExtensionSettings} */
const extensionSettings = extension_settings[extensionFullName];

/** @type {ExtensionSettings} */
const defaultSettings = {
    enabled: true,
    show_warnings: true,
    macros: {
        experimental_macro_engine: false,
        collapse_multiple_newlines: false
    },
    debug: false
};

/** @type {Record<string, (left: string, right: string) => boolean>} */
const ifOperations = {
    not: (left) => !left,
    eq: (left, right) => left === right,
    neq: (left, right) => left !== right,
    gt: (left, right) => left > right,
    gte: (left, right) => left >= right,
    lt: (left, right) => left < right,
    lte: (left, right) => left <= right,
    in: (left, right) => {
        const canProceed = left?.includes && (typeof right === 'string' || Array.isArray(right));

        if (!canProceed) return false;

        return Array.isArray(right) ?
            right.some(it => left.includes(it)) :
            left.includes(right);
    },
    inand: (left, right) => {
        const canProceed = left?.includes && (typeof right === 'string' || Array.isArray(right));

        if (!canProceed) return false;

        return Array.isArray(right) ?
            right.every(it => left.includes(it)) :
            left.includes(right);
    },
    nin: (left, right) => {
        const canProceed = left?.includes && (typeof right === 'string' || Array.isArray(right));

        if (!canProceed) return false;

        return Array.isArray(right) ?
            right.some(it => !left.includes(it)) :
            !left.includes(right);
    },
    ninand: (left, right) => {
        const canProceed = left?.includes && (typeof right === 'string' || Array.isArray(right));

        if (!canProceed) return false;

        return Array.isArray(right) ?
            right.every(it => !left.includes(it)) :
            !left.includes(right);
    },
    and: (left, right) => Boolean(left && right),
    or: (left, right) => Boolean(left || right),
    nor: (left, right) => !Boolean(left || right),
    len: (left, right) => left?.length !== undefined && left.length >= Number(right),
    ovlp: (left, right) => {
        const leftArray = (typeof left === 'string' && left.includes(',')) ? left.split(/,( )*/) : left;
        const rightArray = (typeof right === 'string' && right.includes(',')) ? right.split(/,( )*/) : right;

        if (!Array.isArray(leftArray) || !Array.isArray(rightArray))
            return false;

        return leftArray.some(it => rightArray.includes(it));
    },
    test: (left, right) => {
        const match = getMatchSource(left);

        if (typeof match === 'string')
            return ifOperations.in(right, match);

        if (match instanceof RegExp)
            return match.test(String(right));

        return false;
    }
};

const localEnumProviders = {
    /** All possible fields that can be set in a WI entry */
    wiEntryFields: () => Object.entries(newWorldInfoEntryDefinition).map(([key, value]) =>
        new SlashCommandEnumValue(
            key,
            `[${value.type}] default: ${(typeof value.default === 'string' ? `'${value.default}'` : value.default)}`,
            enumTypes.enum,
            enumIcons.getDataTypeIcon(value.type)
        )
    ),

    /** All existing UIDs based on the file argument as world name */
    wiUids: (/** @type {SlashCommandExecutor} */ executor) => {
        const file = executor.namedArgumentList.find(it => it.name == 'file')?.value;
        if (file instanceof SlashCommandClosure) throw new Error('Argument \'file\' does not support closures');
        // Try find world from cache
        if (!worldInfoCache.has(file)) return [];
        const world = worldInfoCache.get(file);
        if (!world) return [];
        return Object.entries(world.entries).map(([uid, data]) =>
            new SlashCommandEnumValue(uid, `${data.comment ? `${data.comment}: ` : ''}${data.key.join(', ')}${data.keysecondary?.length ? ` [${Object.entries(world_info_logic).find(([_, value]) => value == data.selectiveLogic)[0]}] ${data.keysecondary.join(', ')}` : ''} [${getWiPositionString(data)}]`,
                enumTypes.enum, enumIcons.getWiStatusIcon(data)));
    },
}

let macroRegistered = false;

const HTML_TEMPLATES = {
	/**
     * @param {string} [fileName]
     * @param {HTMLTemplateGetOptions} [options]
     * @returns {Promise<JQuery<HTMLElement>>}
     */
    get: async function(fileName = 'settings', {clone = false} = {}) {
		const extensionFolderPath = HTML_TEMPLATES.extensionFolderPath;

		if (!HTML_TEMPLATES[fileName]) {
			try {
				await $.get(`${extensionFolderPath}/source/templates/${fileName}.html`)
					.done(function(response) {
						HTML_TEMPLATES[fileName] = $(response);
					})
			} catch (err) {
				const is404 = err?.status === 404;

				error('Template rendering error.', {err});

				if (is404 && !HTML_TEMPLATES.didFallbackFetch) {
					HTML_TEMPLATES.extensionFolderPath = `${HTML_TEMPLATES.extensionFolderPath}.git`;
					HTML_TEMPLATES.didFallbackFetch = true;

					error(`Failed to fetch ${fileName}.html, attempting fallback path...`, {err, HTML_TEMPLATES: structuredClone({
						extensionFolderPath: HTML_TEMPLATES.extensionFolderPath,
						didFallbackFetch: HTML_TEMPLATES.didFallbackFetch,
					})});

					return await HTML_TEMPLATES.get(fileName, {clone});
				}
			}
        }

        const $file = HTML_TEMPLATES[fileName];

        if (!$file) {
            toastr.warning(t`HTML template could not be loaded`, extensionName);
            return $();
        }

		return clone ? $file.clone() : $file;
    },
	didFallbackFetch: false,
	extensionFolderPath,
};

/**
 * ST sends objects to command in a weird format that often require parsing them again.
 * For some reason it can randomly escape children objects.
 */
const CustomJSON = {
    stringify: JSON.stringify,

    /**
     * @param {string} text
     * @returns {string}
     */
    parse(text) {
        return JSON.parse(text, (key, value) => {
            try {
                return JSON.parse(value);
            } catch (error) {
                return value;
            }
        });
    },
}

// * MARK:Debugs methods

/**
 * @param  {...any} msg
 * @returns {void}
 */
const log = function (...msg) {
    if (!extensionSettings.enabled || !extensionSettings.debug) return;
    console.log(`[${extensionName}]`, ...msg);
};

/**
 * @param  {...any} msg
 * @returns {void}
 */
const debug = function (...msg) {
    if (!extensionSettings.enabled || !extensionSettings.debug) return;
    console.debug(`[${extensionName}]`, ...msg);
};

/**
 * @param  {...any} msg
 * @returns {void}
 */
const warn = function (...msg) {
    if (!extensionSettings.enabled || !extensionSettings.debug) return;
    console.warn(`[${extensionName}]`, ...msg);
};

/**
 * @param  {...any} msg
 * @returns {void}
 */
const error = function (...msg) {
    if (!extensionSettings.enabled || !extensionSettings.debug) return;
    console.error(`[${extensionName}]`, ...msg);
};

// * MARK:Extension methods

/**
 * @param {string} str
 * @returns {string}
 */
function escapeNewlines(str) {
    return str
        .replace(/\r\n/g, '\\r\\n')
        .replace(/\t/g, '\\t')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r');
}

/**
 * @param {string} str
 * @returns {string}
 */
function unEscapeNewlines(str) {
    return str
        .replace(/\\r\\n/g, '\r\n')
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t')
        .replaceAll('<br>', '\n');
}

/**
 * @param {string} text
 * @returns {boolean}
 */
function isLikelyRegex(text) {
    const startsWith = /^\//;
    const endsWith = /\/[a-z]*$/;

    return startsWith.test(text) && endsWith.test(text);
}

function getWiPositionString(entry) {
    switch (entry.position) {
        case world_info_position.before: return '↑Char';
        case world_info_position.after: return '↓Char';
        case world_info_position.EMTop: return '↑EM';
        case world_info_position.EMBottom: return '↓EM';
        case world_info_position.ANTop: return '↑AT';
        case world_info_position.ANBottom: return '↓AT';
        case world_info_position.atDepth: return `@D${enumIcons.getRoleIcon(entry.role)}`;
        default: return '<Unknown>';
    }
}

/** Determines if params are valid strings
    @param {Array} params - An Array of strings
    @param {Array} names - Optional array of titles for the warning message
    @returns {boolean}
*/
function checkStrings(params, names = []) {
    let valid = true;

    for (let i = 0; i < params.length; i++) {
        const string = params[i];
        const name = names[i] ?? 'An argument';

        if (!isNaN(Number(string))) {
            continue;
        }

        if (!String(string).trim() || !string) {
            if (extensionSettings.show_warnings) toastr.warning(t`${name} is empty`, extensionName);

            valid = false;
            break;
        }
    }

    return valid;
}

/** Get a world info entries
    @param {String} file - Name of the lorebook
    @returns {Promise<WIEntry[]>}
*/
async function getEntriesFromFile(file) {
    if (!file || !world_names.includes(file)) {
        // @ts-ignore
        if (extensionSettings.show_warnings) toastr.warning(t`Valid World Info file name is required`, extensionName);
        return [];
    }

    const data = await loadWorldInfo(file);

    if (!data || !('entries' in data)) {
        // @ts-ignore
        if (extensionSettings.show_warnings) toastr.warning(t`World Info file has an invalid format`, extensionName);
        return [];
    }

    const entries = Object.values(data.entries);

    if (!entries || entries.length === 0) {
        // @ts-ignore
        if (extensionSettings.show_warnings) toastr.warning(t`World Info file has no entries`, extensionName);
        return [];
    }

    return entries;
}

/**
 * Checks if a string is "true" value.
 * @param {string} arg String to check
 * @returns {boolean} True if the string is true, false otherwise.
 */
function isTrueBoolean(arg) {
    return ['on', 'true', '1'].includes(arg?.trim()?.toLowerCase());
}

/**
 * @param {string} search
 * @param {object} [options]
 * @param {boolean} [options.allowAvatar]
 * @return {Character}
 */
function findCharacter(search, {allowAvatar = true} = {}) {
    const {characters, groupId, groups} = context();
    const group = groupId ? groups.find(g => g.id === groupId) : null;
    const members = group ? characters.filter(c => group.members.includes(c.avatar)) : [];
    let character;

    search = String(search).trim();

    if (allowAvatar) character = members.find(m => m.avatar === search);
    if (allowAvatar && !character) character = characters.find(c => c.avatar === search);

    if (!character) character = members.find(m => m.name === search);
    if (!character) character = characters.find(c => c.name === search);

    return character;
}

/** Get the UID of world info entry
    @param {Object} args - Lorebook name and entry field to match
    @param {string} unnamed - Value to match against args
    @returns {Promise<string>} UID of the found lorebook entry
*/
async function getEntryUid(args, unnamed = '') {
    let {file = '', field = 'content', includes = 'false', value = ''} = args;
    const entries = await getEntriesFromFile(file);

    if (!entries?.length) return '';

    if (newWorldInfoEntryTemplate[field] === undefined) {
        if (extensionSettings.show_warnings) toastr.warning(t`Valid field name is required`, extensionName);
        return '';
    }

    includes = isTrueBoolean(includes);

    log({args, unnamed, entries});

    const macroedValue = substituteParams(unnamed || value || '');
    const target = entries.find(entry => {
        return includes ?
            substituteParams(String(entry[field])).includes(macroedValue) :
            substituteParams(String(entry[field])) === macroedValue
    });

    if (!target) {
        if (extensionSettings.show_warnings) toastr.warning(t`No match found`, extensionName);
        return '';
    }

    const uid = target.uid;

    return String(uid);
}

/** Get the raw, un-macro-parsed content of an entry field
    @param {Object} args - Lorebook name and entry field to match
    @param {String} uid - UID of the target entry
    @returns {Promise<String>} Raw text content of the field found from the lorebook
*/
async function getRawEntryField(args, uid) {
    const file = args.file;
    const field = args.field || 'content';

    const entries = await getEntriesFromFile(file);

    if (!entries?.length) {
        return '';
    }

    const entry = entries.find(x => String(x.uid) === String(uid));

    if (!entry) {
        // @ts-ignore
        if (extensionSettings.show_warnings) toastr.warning('Valid UID is required', extensionName);
        return '';
    }

    if (newWorldInfoEntryTemplate[field] === undefined) {
        // @ts-ignore
        if (extensionSettings.show_warnings) toastr.warning('Valid field name is required', extensionName);
        return '';
    }

    const fieldValue = entry[field];

    if (fieldValue === undefined) {
        return '';
    }

    if (Array.isArray(fieldValue)) {
        return JSON.stringify(fieldValue);
    }

    return String(fieldValue);
}

/**
 * @param {NamedArguments} args
 * @param {any} target
 * @returns {{get: Function; set: Function;}}
 */
function findGetSetForCommandScope(args, target) {
    let get, set;

    if (args?._scope && args._scope.existsVariable(target)) {
        get = () => args._scope.getVariable(target);
        set = (value) => args._scope.setVariable(target, JSON.stringify(value));
    } else if (localVariables.has(target)) {
        get = () => localVariables.get(target);
        set = (value) => {
            localVariables.set(target, value);
            saveChat();
        };
    } else if (globalVariables.has(target)) {
        get = () => globalVariables.get(target);
        set = (value) => {
            globalVariables.set(target, value);
            saveSettingsDebounced();
        };
    } else {
        get = () => target;
        set = () => {};
    }

    return {get, set};
}

/**
 * @param {NamedArguments} args
 * @param {string} target
 * @returns {any[]}
 */
function findArrayFromScope(args, target) {
    const { get } = findGetSetForCommandScope(args, target);
    const list = get();
    const listType = typeof list;
    const validValue = getIndexValidTypes.includes(listType);

    if (!validValue) return [];

    try {
        const value = listType === 'string' ?
            JSON.parse(escapeNewlines(list)) :
            Array.from(list ?? []);

        return Array.isArray(value) ? value : [];
    } catch (error) {
        log('Raw Parse Failed', {error});

        return [];
    }
}

/**
 * @param {NamedArguments} args
 * @param {string|string[]} target
 * @param {object} options
 * @param {string} [options.operation]
 * @param {boolean} [options.returnList]
 * @returns {string}
 */
function arrayManipulationCommand(args, [target, ...items], {operation = 'pop', returnList = false}) {
    try {
        const { set } = findGetSetForCommandScope(args, target);
        const parsedList = findArrayFromScope(args, target);

        const value = operation === 'push' ?
            parsedList[operation](...items) :
            parsedList[operation]();

        const result = returnList ? parsedList : value;
        set(parsedList);

        if (typeof result == 'string') return result;

        return JSON.stringify(result);
    } catch (err) {
        error({err});
        return '';
    }
}

/**
 * @param {string} value
 * @returns {any}
 */
function parseRawValue(value) {
    /** @type {any} */
    let parsed;

    try {
        parsed = typeof value === 'string' ? JSON.parse(value, (key, value) => {
            try {
                return JSON.parse(value);
            } catch (error) {
                return value;
            }
        }) : value;
    } catch (error) {
        parsed = value;

        if (parsed === 'true') parsed = true;
        if (parsed === 'false') parsed = false;
        if (parsed === 'null') parsed = null;
        if (parsed === 'undefined') parsed = undefined;

        const number = Number(parsed);

        if (!isNaN(number) && /\d/.test(parsed)) parsed = number;
    } finally {
        return parsed;
    }
}

/**
 * @param {string} text
 * @param {Object} [options]
 * @param {string} [options.flagsOverride]
 * @param {string[]} [options.flagsFilter]
 * @returns {string|RegExp}
 */
function getMatchSource(text, {flagsOverride = '', flagsFilter = []} = {}) {
    text = String(text);

    try {
        if (!isLikelyRegex(text))
            throw new Error(`(${text}) is not valid regex`);

        const regex = text.match(/(?<=^\/).*(?=\/[a-z]*$)/s)?.at(0) || '';
        let flags = flagsOverride?.length ? flagsOverride : text.match(/(?<=^\/.*\/)[a-z]*$/s)?.at(0) || '';

        for (const flag of flagsFilter) {
            flags = flags.replaceAll(flag, '');
        }

        log('getMatchSource', {regex, flags});

        return new RegExp(regex, flags);
    } catch (e) {
        debug('[Error]', text, e);

        return text;
    }
}

/**
 * @param {any} value
 * @returns {string}
 */
function returnScriptValue(value) {
    if (typeof value === 'string') return value;

    try {
        return JSON.stringify(value);
    } catch (error) {
        return String(value);
    }
}

// * MARK:Slash Commands

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'findentryexact',
    aliases: ['getentryuid', 'getexactentryuid'],
    callback: async (args, unnamed) => {
        if (!checkStrings([args.file, args.field], ['File', 'Field']))
            return '';

        return await getEntryUid(args, String(unnamed || ''));
    },
    returns: 'entry uid',
    namedArgumentList: [
        SlashCommandNamedArgument.fromProps({
            name: 'file',
            description: 'book name',
            typeList: [ARGUMENT_TYPE.STRING],
            isRequired: true,
            enumProvider: commonEnumProviders.worlds
        }),
        SlashCommandNamedArgument.fromProps({
            name: 'field',
            description: 'field to match',
            typeList: [ARGUMENT_TYPE.STRING],
            defaultValue: 'content',
            isRequired: false,
            enumList: localEnumProviders.wiEntryFields()
        }),
        SlashCommandNamedArgument.fromProps({
            name: 'includes',
            description: 'instead of matching if the field and value are a one to one match, checks if the field includes the value',
            typeList: [ARGUMENT_TYPE.BOOLEAN],
            defaultValue: 'false',
            isRequired: false,
            enumProvider: commonEnumProviders.boolean(),
        }),
        SlashCommandNamedArgument.fromProps({
            name: 'value',
            description: 'value to match against field (deprecated argument - use unnamed argument instead)',
            typeList: [ARGUMENT_TYPE.STRING],
            isRequired: false
        })
    ],
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'value to match against field (case sensitive)',
            typeList: [ARGUMENT_TYPE.STRING],
            isRequired: true,
        }),
    ],
    helpString: `
        <div>
            Get an entry uid by pairing a World Info field and a value, returning the uid of the first match. If no match is found, an empty string is returned.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/get-exact-entry-uid file=chatLore field=comment value="title 1"</code></pre>
                </li>
            </ul>
        </div>
    `
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'get-raw-entry-field',
    aliases: ['getrawentryfield'],
    callback: async (args, uid) => {
        if (!checkStrings([args.file, args.field, uid], ['File', 'Field', 'UID']))
            return '';

        return await getRawEntryField(args, String(uid));
    },
    returns: 'field value',
    namedArgumentList: [
        SlashCommandNamedArgument.fromProps({
            name: 'file',
            description: 'book name',
            typeList: [ARGUMENT_TYPE.STRING],
            isRequired: true,
            enumProvider: commonEnumProviders.worlds,
        }),
        SlashCommandNamedArgument.fromProps({
            name: 'field',
            description: 'field to retrieve (default: content)',
            typeList: [ARGUMENT_TYPE.STRING],
            defaultValue: 'content',
            enumList: localEnumProviders.wiEntryFields(),
        }),
    ],
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'record UID',
            typeList: [ARGUMENT_TYPE.STRING],
            isRequired: true,
            enumProvider: localEnumProviders.wiUids,
        }),
    ],
    helpString: `
        <div>
            Get a raw field value (default: content - no macros replaced) of the record with the UID from the specified book and pass it down the pipe.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/get-raw-entry-field file=chatLore field=content 123</code></pre>
                </li>
            </ul>
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'new-set-from-list',
    aliases: ['newsetfromarray'],
    callback: function (namedArgs,/**@type {string} */ arrayInput) {
        if (!arrayInput) return JSON.stringify([]);

        log('new-set-from-list', {arrayInput});

        try {
            const arrayItems = JSON.parse(arrayInput);
            const isValidArray = Array.isArray(arrayItems);

            if (!isValidArray) return JSON.stringify([]);

            const uniqueItems = Array.from(new Set(arrayItems));

            return JSON.stringify(uniqueItems);
        } catch (error) {
            console.error(extensionName, '- new-set-from-list command error:', error);

            return JSON.stringify([]);
        }
    },
    returns: 'Array with unique items',
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'array input',
            typeList: [ARGUMENT_TYPE.LIST],
            defaultValue: JSON.stringify([]),
            isRequired: true,
        })
    ],
    helpString: `
        <div>
            Create a new set from an array, removing duplicate items.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/new-set-from-list [1, 2, 2, 3, 4, 4] => returns: [1, 2, 3, 4]</code></pre>
                </li>
            </ul>
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'natsort',
    callback: function (namedArgs,/**@type {string} */ arrayInput) {
        if (!arrayInput) return JSON.stringify([]);

        log('natsort input:', arrayInput);

        try {
            const sorter = natsort();
            const arrayItems = JSON.parse(arrayInput);
            const isValidArray = Array.isArray(arrayItems);

            if (!isValidArray) return JSON.stringify([]);

            const sortedArray = arrayItems.sort(sorter);

            return JSON.stringify(sortedArray);
        } catch (error) {
            console.error(extensionName, '- natsort command error:', error);

            return JSON.stringify([]);
        }
    },
    returns: 'Sorted array',
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'array input',
            typeList: [ARGUMENT_TYPE.LIST],
            defaultValue: JSON.stringify([]),
            isRequired: true,
        })
    ],
    helpString: `
        <div>
            Sorts the items from an array using a natural sorting method. Normal sorting would put <code>"Text 10"</code> before <code>"Text 8"</code>, natural sorting places <code>"Text 8"</code> before <code>"Text 10"</code>.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/natsort ["Text 1", "Text 8", "Text 70", "Text 8008", "Text 10"]</code></pre>
                    <small>Returns: <code>["Text 1", "Text 8", "Text 10", "Text 70", "Text 8008"]</code></small>
                </li>
            </ul>
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'shift',
    /**
     * @param {NamedArguments} args
     * @param {string} target
     * @returns {string}
     */
    callback: (args, target) => arrayManipulationCommand(args, [target], {operation: 'shift'}),
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'target list',
            isRequired: true,
            typeList: [
                ARGUMENT_TYPE.VARIABLE_NAME,
                ARGUMENT_TYPE.LIST
            ],
            enumProvider: commonEnumProviders.variables('all'),
        }),
    ],
    returns: 'The removed element',
    helpString: `
        <div>
            Removes the first element from a list and returns it.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/shift ["A", "B", "C"]</code></pre>
                    <small>Returns: <code>"A"</code></small>
                </li>
                <li>
                    <pre><code>/let x [1, 2, 3, 4, 5] | /shift x</code></pre>
                    <small>Returns: <code>1</code></small>
                </li>
            </ul>
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'pop',
    /**
     * @param {NamedArguments} args
     * @param {string} target
     * @returns {string}
     */
    callback: (args, target) => arrayManipulationCommand(args, [target], {operation: 'pop'}),
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'target list',
            isRequired: true,
            typeList: [
                ARGUMENT_TYPE.VARIABLE_NAME,
                ARGUMENT_TYPE.LIST
            ],
            enumProvider: commonEnumProviders.variables('all'),
        }),
    ],
    returns: 'The removed element',
    helpString: `
        <div>
            Removes the last element from a list and returns it.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/pop ["A", "B", "C"]</code></pre>
                    <small>Returns: <code>"C"</code></small>
                </li>
                <li>
                    <pre><code>/let x [1, 2, 3, 4, 5] | /pop x</code></pre>
                    <small>Returns: <code>5</code></small>
                </li>
            </ul>
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'push',
    /**
     * @param {NamedArguments} args
     * @param {string} target
     * @returns {string}
     */
    callback: (args, target) => arrayManipulationCommand(args, target, {operation: 'push', returnList: true}),
    splitUnnamedArgument: true,
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'target list',
            isRequired: true,
            typeList: [
                ARGUMENT_TYPE.VARIABLE_NAME,
                ARGUMENT_TYPE.LIST
            ],
            enumProvider: commonEnumProviders.variables('all'),
        }),
        SlashCommandArgument.fromProps({
            description: 'items to add',
            isRequired: true,
            acceptsMultiple: true,
            typeList: [
                ARGUMENT_TYPE.BOOLEAN,
                ARGUMENT_TYPE.DICTIONARY,
                ARGUMENT_TYPE.LIST,
                ARGUMENT_TYPE.NUMBER,
                ARGUMENT_TYPE.STRING
            ],
        }),
    ],
    returns: 'The updated list',
    helpString: `
        <div>
            Adds an element to a list and returns the updated list.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/let myList [1, 2, 3, 4, 5] | /push myList 6</code></pre>
                    <small>Returns: <code>[1, 2, 3, 4, 5, 6]</code></small>
                </li>
            </ul>
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'array-some',
    /**
     * @param {NamedArguments} args
     * @param {SlashCommandClosure} closure
     * @returns {Promise<'true'|'false'>}
     */
    async callback(args, closure) {
        if (!closure || !args.array) return 'false';

        const isClosure = closure instanceof SlashCommandClosure;
        if (!isClosure) return 'false';

        try {
            const { array } = args;
            const parsedList = findArrayFromScope(args, String(array).trim());
            const names = ['item', 'index'];
            let result;

            log({parsedList});

            if (closure.argumentList.length >= 1) {
                names[0] = closure.argumentList[0]?.name ?? names[0];
                names[1] = closure.argumentList[1]?.name ?? names[1];
            }

            for (const [idx, item] of parsedList.entries()) {
                const value = typeof item === 'string' ? item : JSON.stringify(item);

                closure.scope.setMacro('item', value, true);
                closure.scope.setMacro('index', idx, true);
                closure.argumentList = [
                    /** @type {NamedArgumentAssignment} */({name: names[0], value}),
                    /** @type {NamedArgumentAssignment} */({name: names[1], value: String(idx)}),
                ];

                closure.breakController = new SlashCommandBreakController();

                result = await closure.execute();

                if (result.isAborted) break;
                if (result.isBreak) break;
                if (isTrueBoolean(result.pipe)) break;
            }

            return isTrueBoolean(result?.pipe) ? 'true' : 'false';
        } catch (err) {
            error({err});
            return 'false';
        }
    },
    returns: 'true or false',
    namedArgumentList: [
        SlashCommandNamedArgument.fromProps({
            name: 'array',
            description: 'The list you want to run a test over',
            typeList: [
                ARGUMENT_TYPE.LIST,
                ARGUMENT_TYPE.VARIABLE_NAME,
            ],
            defaultValue: JSON.stringify([]),
            isRequired: true,
            enumProvider: commonEnumProviders.variables('all'),
        }),
    ],
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'Operation that you will perform over the array.',
            typeList: [ARGUMENT_TYPE.CLOSURE],
            defaultValue: '',
            isRequired: true,
        }),
    ],
    helpString: `
        <div>
            It runs a test over the provided array, returning <code>true</code> or <code>false</code> depending on wheter any item in the array passes the test or not. Your test must return <code>true</code> or <code>false</code> on the pipe, otherwise it will return <code>false</code>. As long as one item passes the test, it will return <code>true</code>.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/array-some array="[\\"Text 1\\", \\"Text 2\\"]" {: /tag-exists {{var::item}} :}</code></pre>
                    <small>Returns: <code>true</code> if tag with the name exists</small>
                </li>
                <li>
                    <pre><code>/setvar key=myTagList ["Text 1", "Text 2"] | /array-some array=myTagList {: /tag-exists {{var::item}} :}</code></pre>
                    <small>Returns: <code>true</code> if tag with the name exists</small>
                </li>
                <li>
                    <pre><code>/array-some array="[\\"Text 1\\", \\"Text 2\\"]" {: tag= /tag-exists {{var::tag}} :}</code></pre>
                    <small>Returns: <code>true</code> if tag with the name exists</small>
                </li>
            </ul>
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'foreach',
    /**
     * @param {NamedArguments} args
     */
    async callback(args, value) {
        const originalPipe = args?._scope?.pipe ?? '';
        const isIterableAvailable = value && Array.isArray(value);

        if (!isIterableAvailable) return originalPipe;

        try {
            const [ objectRaw, closure ] = value;
            const isClosure = closure instanceof SlashCommandClosure;

            if (!isClosure) return originalPipe;

            const { get: getObject } = findGetSetForCommandScope(args,
                typeof objectRaw === 'string' ? objectRaw.trim() : objectRaw,
            );

            const object = parseRawValue(structuredClone(getObject()));

            if (typeof object !== 'object') return originalPipe;

            const macroNames = ['item', 'index'];
            let result;

            log({value});

            if (closure.argumentList.length >= 1) {
                macroNames[0] = closure.argumentList[0]?.name ?? macroNames[0];
                macroNames[1] = closure.argumentList[1]?.name ?? macroNames[1];
            }

            for (const [idx, item] of Object.entries(object)) {
                const value = typeof item === 'string' ? item : JSON.stringify(item);

                closure.scope.setMacro('item', value, true);
                closure.scope.setMacro('index', idx, true);
                closure.argumentList = [
                    /** @type {NamedArgumentAssignment} */({name: macroNames[0], value}),
                    /** @type {NamedArgumentAssignment} */({name: macroNames[1], value: String(idx)}),
                ];

                closure.breakController = new SlashCommandBreakController();
                result = await closure.execute();

                if (result.isAborted) break;
                if (result.isBreak) break;
            }

            return String(result?.pipe ?? originalPipe);
        } catch (err) {
            error({err});
            return originalPipe;
        }
    },
    returns: 'true or false',
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'The list you want to run a test over',
            typeList: [
                ARGUMENT_TYPE.LIST,
                ARGUMENT_TYPE.DICTIONARY,
                ARGUMENT_TYPE.VARIABLE_NAME,
            ],
            defaultValue: JSON.stringify([]),
            isRequired: true,
            enumProvider: commonEnumProviders.variables('all'),
        }),
        SlashCommandArgument.fromProps({
            description: 'Operation that you will perform over the array.',
            typeList: [
                ARGUMENT_TYPE.CLOSURE
            ],
            defaultValue: '',
            isRequired: true,
        }),
    ],
    helpString: `
        <div>
            It runs a set of commands once per each item in the provided dictionary or list. The closure containing the commands is given the item and its index, relative to the source object, on each iteration.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/foreach ["Text 1","Text 2"] {: /echo {{var::index}} - {{var::item}} :}</code></pre>
                    <small>The base of how the command works with lists</small>
                </li>
                <li>
                    <pre><code>/foreach {"first":"Text 1","second":"Text 2"} {: /echo {{var::index}} - {{var::item}} :}</code></pre>
                    <small>The base of how the command works with dictionaries</small>
                </li>
                <li>
                    <pre><code>/setvar key=myList ["Text 1","Text 2"] | /foreach myList {: /echo {{var::index}} - {{var::item}} :}</code></pre>
                    <small>Variable names are accepted</small>
                </li>
                <li>
                    <pre><code>/foreach myList {: text= i= /echo {{var::i}} - {{var::text}} :}</code></pre>
                    <small>You can override <code>item</code> and <code>index</code> exposed var names</small>
                </li>
            </ul>
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'array-merge',
    /**
     * @param {NamedArguments} args
     * @param {string} value
     * @returns {string}
     */
    callback(args, value) {
        if (!args.source) return '[]';

        try {
            const { source: rawSource } = args;
            const sourceArray = structuredClone(findArrayFromScope(args, String(rawSource)) || []);
            const toMergeArray = structuredClone(findArrayFromScope(args, String(value)) || []);

            const newArray = [
                ...sourceArray,
                ...toMergeArray,
            ];

            return JSON.stringify(newArray);
        } catch (err) {
            error({err});
            return String(args.source);
        }
    },
    returns: 'the new array',
    namedArgumentList: [
        SlashCommandNamedArgument.fromProps({
            name: 'source',
            description: 'The list where the items will be added to',
            typeList: [
                ARGUMENT_TYPE.LIST,
                ARGUMENT_TYPE.VARIABLE_NAME,
            ],
            defaultValue: JSON.stringify([]),
            isRequired: true,
            enumProvider: commonEnumProviders.variables('all'),
        }),
    ],
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'List to be merged with the source.',
            typeList: [
                ARGUMENT_TYPE.LIST,
                ARGUMENT_TYPE.VARIABLE_NAME,
            ],
            defaultValue: '',
            isRequired: true,
        }),
    ],
    helpString: `
        <div>
            It will merge the items from two arrays into one. It will not modify the source, and it will return the new array.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/array-merge source="[\\"Text 1\\", \\"Text 2\\"]" "[\\"Text 3\\", \\"Text 4\\"]" </code></pre>
                    <small>Returns: <code>["Text 1", "Text 2", "Text 3", "Text 4"]</code></small>
                </li>
            </ul>
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'delete-at',
    /**
     * @param {NamedArguments} args
     * @param {string} value
     * @returns {string}
     */
    callback(args, value) {
        const returnOnError = value || ''
        if (!args.index) return returnOnError;

        try {
            const { get: getSource } = findGetSetForCommandScope(args, String(value).trim());
            const { get: getIndex } = findGetSetForCommandScope(args, String(args.index).trim());

            const rawDeletionSource = structuredClone(getSource() || '');
            const rawIndex = structuredClone(getIndex() || '');

            const deletionSource = parseRawValue(rawDeletionSource);
            const index = parseRawValue(rawIndex);

            if (!deletionSource || !rawIndex) return returnOnError;
            if (typeof deletionSource !== 'object') return returnOnError;

            if (Array.isArray(deletionSource)) {
                if (typeof index !== 'number') return returnOnError;

                deletionSource.splice(index, 1);
            } else {
                delete deletionSource[index];
            }

            return JSON.stringify(deletionSource);
        } catch (err) {
            error({err});
            return returnOnError;
        }
    },
    returns: 'the new array',
    namedArgumentList: [
        SlashCommandNamedArgument.fromProps({
            name: 'index',
            description: 'The index to remove from the list or dictionary.',
            typeList: [
                ARGUMENT_TYPE.STRING,
                ARGUMENT_TYPE.VARIABLE_NAME,
            ],
            defaultValue: JSON.stringify([]),
            isRequired: true,
            enumProvider: commonEnumProviders.variables('all'),
        }),
    ],
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'Deletion source.',
            typeList: [
                ARGUMENT_TYPE.DICTIONARY,
                ARGUMENT_TYPE.LIST,
                ARGUMENT_TYPE.VARIABLE_NAME,
            ],
            defaultValue: '',
            isRequired: true,
            enumProvider: commonEnumProviders.variables('all'),
        }),
    ],
    helpString: `
        <div>
            It will delete the selected index from the list or array. It accepts variable names both at the source and value. If a variable name is given, it will not be modified.
        </div>
        <div>
            <strong>Example:</strong>
            <ul>
                <li>
                    <pre><code>/delete-at index="name" {name: "John", age: 30}</code></pre>
                    <small>Returns: <code>{age: 30}</code></small>
                </li>
                <li>
                    <pre><code>/delete-at index="1" [0, 1, 2, 3]</code></pre>
                    <small>Returns: <code>[0, 2, 3]</code></small>
                </li>
            </ul>
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'replace-once',
    callback: function(args, value = '') {
        if (!value) return '';

        try {
            const { mode = 'literal', pattern: rawPattern, replacer = '' } = args;
            const pattern = getMatchSource(String(rawPattern), {flagsFilter: ['g']});
            let result = '';

            if (mode === 'literal') {
                result = String(value).replace(String(rawPattern), String(replacer));
            }

            if (mode === 'regex') {
                result = String(value).replace(pattern, String(replacer));
            }

            return result;
        } catch (err) {
            error({err});
            return '';
        }
    },
    returns: 'the modified text',
    namedArgumentList: [
        SlashCommandNamedArgument.fromProps({
            name: 'mode',
            description: 'Replaces an occurrence of a pattern',
            defaultValue: 'literal',
            isRequired: false,
            forceEnum: true,
            typeList: [
                ARGUMENT_TYPE.STRING,
            ],
            enumList: [
                new SlashCommandEnumValue('literal'),
                new SlashCommandEnumValue('regex'),
            ],
        }),
        SlashCommandNamedArgument.fromProps({
            name: 'pattern',
            description: 'Pattern to search with',
            isRequired: true,
            typeList: [
                ARGUMENT_TYPE.STRING,
            ],
        }),
        SlashCommandNamedArgument.fromProps({
            name: 'replacer',
            description: 'Replacement for the text match',
            defaultValue: '',
            isRequired: false,
            typeList: [
                ARGUMENT_TYPE.STRING,
            ],
        }),
    ],
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'Text to affect',
            typeList: [
                ARGUMENT_TYPE.STRING,
            ],
            defaultValue: '',
            isRequired: true,
        }),
    ],
    helpString: `
        <div>
            It replaces text within the provided string based on the pattern. It just replaces the first match found.
        </div>
    `,
}));

SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'yaml-to-json',
    callback(args, value = '') {
        if (typeof value !== 'string') return '';

        const { mode = 'yaml' } = args;
        const stringifier = mode === 'yaml' ? yaml : CustomJSON;
        let object;

        try {
            object = CustomJSON.parse(value);
        } catch {
            object = undefined;
        }

        try {
            if (!object) object = yaml.parse(value);
        } catch {
            object = undefined;
        }

        if (!object) return '';

        try {
            return stringifier.stringify(object);
        } catch (err) {
            error({err, object, args, value});
            return '';
        }
    },
    namedArgumentList: [
        SlashCommandNamedArgument.fromProps({
            name: 'mode',
            description: 'Selects whether YAML or JSON is converted into the other',
            defaultValue: 'yaml',
            isRequired: false,
            forceEnum: true,
            typeList: [
                ARGUMENT_TYPE.STRING,
            ],
            enumList: [
                new SlashCommandEnumValue('yaml', 'It will convert JSON to YAML format (default)'),
                new SlashCommandEnumValue('json', 'It will convert YAML to JSON format'),
            ],
        }),
    ],
    unnamedArgumentList: [
        SlashCommandArgument.fromProps({
            description: 'Text to affect',
            typeList: [
                ARGUMENT_TYPE.STRING,
                ARGUMENT_TYPE.DICTIONARY,
            ],
            isRequired: true,
        }),
    ],
    helpString: `
        <div>
            It will transform YAML text into a JSON compatible object, and JSON compatible objects into YAML text.
        </div>
    `,
}));


// * MARK:Macros Registration

function registerMacros() {
    const hasEngine = 'macros' in context();

    if (
        !hasEngine ||
        !extensionSettings.enabled ||
        !extensionSettings.macros.experimental_macro_engine ||
        !powerUserSettings.experimental_macro_engine
    ) return warn('Macros 2.0 experimental engine is disabled');

    log('Macros 2.0 experimental engine is enabled');

    macroRegistered = true;

    const { macros } = context();

    macros.register('sorttext', {
        category: macros.category.UTILITY,
        returnType: macros.valueType.STRING,
        description: 'It breaks the input text into lines, sorts them alphabetically, and then joins them back together.',
        unnamedArgs: [{
            name: 'text',
            type: macros.valueType.STRING,
            description: 'The text to sort.',
        }, {
            name: 'separator',
            type: macros.valueType.STRING,
            description: 'The delimiter used to split lines.',
        }, {
            name: 'glue',
            type: macros.valueType.STRING,
            description: 'Text used to join the sorted lines (default: \\n).',
            optional: true,
            defaultValue: '\\n',
        }],
        delayArgResolution: false,
        handler: function ({args: [text, separator, glue], resolve}) {
            glue = !glue ? '\\n' : glue;
            text = resolve(text || '');

            const sorter = natsort();
            const parsedSeparator = unEscapeNewlines(separator);
            const parsedGlue = unEscapeNewlines(glue);

            /** @type {RegExp|string} */
            const finalSeparator = getMatchSource(parsedSeparator);
            const textLines = text.split(finalSeparator);

            if (!textLines.length) return '';

            const filtered = textLines
                .filter(text => text?.length >= 1)

            if (!filtered.length) return '';

            const joined = filtered
                .sort((a,b) => sorter(a,b))
                .join(parsedGlue);

            log('sorttext macro:', {text, finalSeparator, parsedSeparator, parsedGlue, textLines, joined});

            if (extensionSettings.macros.collapse_multiple_newlines)
                return joined.replaceAll(/(\r?\n){2,}/g, '\n');
            else return joined;
        }
    });

    macros.register('getvarindexes', {
        category: macros.category.UTILITY,
        list: {
            min: 0,
        },
        returnType: Object.values(macros.valueType),
        description: 'Fetches the value of a local variable at a given index path.',
        unnamedArgs: [{
            name: 'varname',
            type: macros.valueType.STRING,
            description: 'The name of the variable.',
            optional: false,
        },{
            name: 'indexes',
            type: macros.valueType.STRING,
            description: 'The index/es used to target a value of the variable.',
            optional: false,
        }],
        handler: function ({args: [name, ...indexes]}) {
            log('getvarindexes', {name, indexes: structuredClone(indexes)});

            if (!indexes?.length) return '';

            const rawVariable = localVariables.get(name);
            const rawType = typeof rawVariable;

            if (!rawVariable || !getIndexValidTypes.includes(rawType)) return '';

            try {
                const variable = parseRawValue(rawVariable);

                if (!variable || typeof variable !== 'object') return '';

                let result = variable[indexes.shift()];

                for (const index of indexes)
                    result = result[index];

                log('getvarindexes', {variable, result});

                return returnScriptValue(result);
            } catch (err) {
                error({err, name, indexes});
                return '';
            }
        }
    });

    macros.register('getglobalvarindexes', {
        category: macros.category.UTILITY,
        list: {
            min: 0
        },
        returnType: Object.values(macros.valueType),
        description: 'Fetches the value of a global variable at a given index path.',
        unnamedArgs: [{
            name: 'varname',
            type: macros.valueType.STRING,
            description: 'The name of the global variable.',
            optional: false,
        },{
            name: 'indexes',
            type: macros.valueType.STRING,
            description: 'The index/es used to target a value of the global variable.',
            optional: false,
        }],
        handler: function ({args: [name, ...indexes]}) {
            log('getglobalvarindexes', {name, indexes: structuredClone(indexes)});

            if (!indexes?.length) return '';

            const rawVariable = globalVariables.get(name);
            const rawType = typeof rawVariable;

            if (!rawVariable || !getIndexValidTypes.includes(rawType)) return '';

            try {
                const variable = parseRawValue(rawVariable);

                if (!variable || typeof variable !== 'object') return '';

                let result = variable[indexes.shift()];

                for (const index of indexes)
                    result = result[index];

                log('getglobalvarindexes', {variable, result});

                return returnScriptValue(result);
            } catch (err) {
                error({err, name, indexes});
                return '';
            }
        }
    });

    macros.register('setvarindexes', {
        category: macros.category.UTILITY,
        list: {
            min: 0
        },
        returnType: macros.valueType.STRING,
        returns: 'It returns an empty string.',
        description: 'Sets the value of a local variable at a given index path.',
        unnamedArgs: [{
            name: 'varname',
            type: macros.valueType.STRING,
            description: 'The name of the variable.',
            optional: false,
        },{
            name: 'value',
            type: Object.values(macros.valueType),
            description: 'New value of the variable at the given index.',
            optional: false,
        },{
            name: 'indexes',
            type: macros.valueType.STRING,
            description: 'The index/es used to target a value of the variable.',
            optional: false,
        }],
        handler: function ({args: [varname, value, ...indexes]}) {
            log('setvarindexes', {
                varname,
                value,
                indexes: structuredClone(indexes)
            });

            if (!indexes?.length) return '';

            const rawVariable = localVariables.get(varname);
            const rawType = typeof rawVariable;

            if (!rawVariable || !getIndexValidTypes.includes(rawType)) return '';

            const parsedValue = parseRawValue(value);

            try {
                const variable = structuredClone(parseRawValue(rawVariable));

                if (!variable || typeof variable !== 'object')
                    return '';

                const lastIndex = indexes.pop();
                let current = variable;

                for (const index of indexes)
                    current = current[index];

                const pushValue = Array.isArray(current) && Number(lastIndex) < 0;

                if (pushValue) current.push(parsedValue);
                else current[lastIndex] = parsedValue;

                log('setvarindexes', {variable});

                localVariables.set(varname, variable);
            } catch (err) {
                error({err});
            } finally {
                return '';
            }
        }
    });

    macros.register('setglobalvarindexes', {
        category: macros.category.UTILITY,
        list: {
            min: 0
        },
        returnType: macros.valueType.STRING,
        returns: 'It returns an empty string.',
        description: 'Sets the value of a global variable at a given index path.',
        unnamedArgs: [{
            name: 'varname',
            type: macros.valueType.STRING,
            description: 'The name of the global variable.',
            optional: false,
        },{
            name: 'value',
            type: Object.values(macros.valueType),
            description: 'New value of the global variable at the given index.',
            optional: false,
        },{
            name: 'indexes',
            type: macros.valueType.STRING,
            description: 'The index/es used to target a value of the global variable.',
            optional: false,
        }],
        handler: function ({args: [varname, value, ...indexes]}) {
            log('setglobalvarindexes', {
                varname,
                value,
                indexes: structuredClone(indexes)
            });

            if (!indexes?.length) return '';

            const rawVariable = globalVariables.get(varname);
            const rawType = typeof rawVariable;

            if (!rawVariable || !getIndexValidTypes.includes(rawType)) return '';

            const parsedValue = parseRawValue(value);

            try {
                const variable = structuredClone(parseRawValue(rawVariable));

                if (!variable || typeof variable !== 'object')
                    return '';

                const lastIndex = indexes.pop();
                let current = variable;

                for (const index of indexes)
                    current = current[index];

                const pushValue = Array.isArray(current) && Number(lastIndex) < 0;

                if (pushValue) current.push(parsedValue);
                else current[lastIndex] = parsedValue;

                log('setglobalvarindexes', {variable});

                globalVariables.set(varname, variable);
            } catch (err) {
                error({err});
            } finally {
                return '';
            }
        }
    });

    macros.register('arrayjoin', {
        category: macros.category.UTILITY,
        returnType: macros.valueType.STRING,
        description: 'It will merge a list into a string, using the input text as glue.',
        unnamedArgs: [{
            name: 'list',
            description: 'variable name or array',
            defaultValue: '[]',
            optional: false,
            type: macros.valueType.STRING,
        }, {
            name: 'glue',
            description: 'text used to glue list items together',
            defaultValue: ', ',
            optional: true,
            type: macros.valueType.STRING,
        }],
        handler({args: [list, glue]}) {
            log('arrayjoin', {list, glue});

            if (!list?.length) return '';

            /** @type {any[]} */
            let array;

            try {
                array = localVariables.get(list) || globalVariables.get(list) || list;
                array = typeof array === 'string' ? JSON.parse(array) : array;
                array = Array.isArray(array) ? array : [];
            } catch (err) {
                error('Error parsing an array', err);
                return '';
            }

            if (!array?.length) return '';

            try {
                return array.join(glue || ', ');
            } catch (err) {
                error('Error joining array', err);
                return '';
            }
        }
    });

    macros.register('arrayshuffle', {
        category: macros.category.UTILITY,
        returnType: macros.valueType.STRING,
        description: 'It will merge a list into a string, using the input text as glue. The items will be sorted randomly (shuffled) before gluing them together.',
        unnamedArgs: [{
            name: 'list',
            description: 'variable name or array',
            defaultValue: '[]',
            optional: false,
            type: macros.valueType.STRING,
        }, {
            name: 'glue',
            description: 'text used to glue list items together',
            defaultValue: ', ',
            optional: true,
            type: macros.valueType.STRING,
        }],
        handler({args: [list, glue]}) {
            log('arrayjoin', {list, glue});

            if (!list?.length) return '';

            /** @type {any[]} */
            let array;

            try {
                array = localVariables.get(list) || globalVariables.get(list) || list;
                array = typeof array === 'string' ? JSON.parse(array) : array;
                array = Array.isArray(array) ? array : [];

                if (!array?.length) return '';

                return array
                    .toSorted(() => Math.random() - 0.5)
                    .join(glue || ', ');
            } catch (err) {
                error('[Error parsing an array]', err);
                return list;
            }
        }
    });

    macros.register('condition', {
        category: macros.category.UTILITY,
        description: 'Allows to perform a boolean operation based off the given parameters. The rule operations are the same as the /if command. There are extra comparison rules. ovlp: Checks if two arrays overlap, sharing a value - It accepts comma separated lists. test: Checks if regex at the left finds a match in text at right. and: Checks if both left and right are truth. or: Checks if either left or right is truth. nor: Checks if both left and right are not truth. len: Checks if the length of left (array or text) is equal or higher than the value sent at right (number). inand: Works the same as the rule in, but if the right argument is an array, it will return true if all of its items are included in the left argument. ninand: Works the same as the rule nin, but if the right argument is an array, it will return true if none of its items are included in the left argument.',
        returnType: macros.valueType.BOOLEAN,
        unnamedArgs: [{
            name: 'left',
            description: 'The main value to compare against',
            optional: false,
            type: [
                macros.valueType.BOOLEAN,
                macros.valueType.INTEGER,
                macros.valueType.NUMBER,
                macros.valueType.STRING,
            ],
        }, {
            name: 'rule',
            description: 'Operation to perform against the main value',
            optional: true,
            type: macros.valueType.STRING,
        }, {
            name: 'right',
            description: 'Value to compare against the main value - Only optional if rule is not',
            optional: true,
            type: [
                macros.valueType.BOOLEAN,
                macros.valueType.INTEGER,
                macros.valueType.NUMBER,
                macros.valueType.STRING,
            ],
        }],
        handler({args: [left, rule, right]}) {
            log('condition', {left, rule, right});

            rule = rule?.toLowerCase();

            if (rule in ifOperations !== true) {
                return String(isTrueBoolean(left));
            }

            let parsedLeft = '', parsedRight = '';

            try {
                parsedLeft = localVariables.get(left);
                parsedLeft = parsedLeft === '' ? globalVariables.get(left) : parsedLeft;
            } catch (error) {}

            try {
                parsedRight = localVariables.get(right);
                parsedRight = parsedRight === '' ? globalVariables.get(right) : parsedRight;
            } catch (error) {}

            parsedLeft = parseRawValue(parsedLeft === '' ? left : parsedLeft);
            parsedRight = parseRawValue(parsedRight === '' ? right : parsedRight);

            const result = ifOperations[rule](parsedLeft, parsedRight);

            log('condition', {parsedLeft, rule, parsedRight, result});

            return String(result || false);
        },
    });
}

// * MARK:Settings Controls

const settingsCallbacks = {
    /**	Triggers on enabled setting change. */
    enabled: () => {
        // Nothing by the moment
    },

    experimental_macro_engine_first_run: true,
    experimental_macro_engine: () => {
        if (settingsCallbacks.experimental_macro_engine_first_run)
            return settingsCallbacks.experimental_macro_engine_first_run = false;

        if (extensionSettings.macros.experimental_macro_engine && !macroRegistered)
            toastr.warning(t`Refresh the tab to use the new engine`, extensionName);

        if (!extensionSettings.macros.experimental_macro_engine && macroRegistered)
            toastr.warning(t`Refresh the tab to disable the experimental engine`, extensionName);
    }
};

/** Changes a setting value and triggers a callback if there's any on settingsCallbacks. */
function settingsBooleanButton(event) {
    const target = event.target;
    const value = Boolean($(target).prop("checked"));
    const setting = target.getAttribute("kofe-script-setting");

    const hasPrefix = setting.split("/").length > 1;
    const settingPrefix = hasPrefix ? setting.split("/")[0] : "";
    const settingName = setting.replace(`${settingPrefix}/`, "");

    const callback = settingsCallbacks[settingName];

    if (hasPrefix)
        extensionSettings[settingPrefix][settingName] = value;
    else extensionSettings[setting] = value;

    if (callback) callback();

    log("toggleSetting " + setting, value);
    saveSettingsDebounced();
}

/**	Logs setting's values. */
function displaySettings() {
    console.debug("[" + extensionName + "]", `The extension is ${extensionSettings.enabled ? "active" : "not active"}`);
    console.debug("[" + extensionName + "]", `Show warnings is ${extensionSettings.show_warnings ? "enabled" : "disabled"}`);

    console.debug("[" + extensionName + "]", `Macros - Experimental Macro Engine is ${extensionSettings.macros.experimental_macro_engine ? "enabled" : "disabled"}`);
    console.debug("[" + extensionName + "]", `Macros - Collapse Multiple Newlines is ${extensionSettings.macros.collapse_multiple_newlines ? "enabled" : "disabled"}`);

    console.debug("[" + extensionName + "]", `Debug mode is ${extensionSettings.debug ? "active" : "not active"}`);
    console.debug("[" + extensionName + "]", structuredClone(extensionSettings));
}

/** Append settings menu on ST and set listeners. */
async function loadSettingsMenu() {
    const settingsHtml = await HTML_TEMPLATES.get('settings');

    $('#extensions_settings2').append(settingsHtml);

    // Event Listeners for the extension HTML
    $(`#${htmlSuffix}-enable`).on('input', settingsBooleanButton);
    $(`#${htmlSuffix}-show-warnings`).on('input', settingsBooleanButton);
    $(`#${htmlSuffix}-experimetal-macro-engine`).on('input', settingsBooleanButton);
    $(`#${htmlSuffix}-collapse-multiple-newlines`).on('input', settingsBooleanButton);

    $(`#${htmlSuffix}-debug`).on('input', settingsBooleanButton);
    $(`#${htmlSuffix}-check-configuration`).on('click', displaySettings);

    log('loadHTMLSettings');

    $(`#${htmlSuffix}-enable`).prop('checked', extensionSettings.enabled).trigger('input');
    $(`#${htmlSuffix}-show-warnings`).prop('checked', extensionSettings.show_warnings).trigger('input');
    $(`#${htmlSuffix}-experimetal-macro-engine`).prop('checked', extensionSettings.macros.experimental_macro_engine).trigger('input');
    $(`#${htmlSuffix}-collapse-multiple-newlines`).prop('checked', extensionSettings.macros.collapse_multiple_newlines).trigger('input');

    $(`#${htmlSuffix}-debug`).prop('checked', extensionSettings.debug).trigger('input');

    log('setSettingsMenu', extensionSettings);
}

// * MARK:Initialize Extension

eventSource.once(eventTypes.APP_INITIALIZED, async function () {
    if (!context().extensionSettings[extensionFullName]) {
        context().extensionSettings[extensionFullName] = structuredClone(defaultSettings);
    }

    for (const key of Object.keys(defaultSettings)) {
        if (context().extensionSettings[extensionFullName][key] === undefined) {
            context().extensionSettings[extensionFullName][key] = defaultSettings[key];
        }
    }

    await loadSettingsMenu();
    registerMacros();
});
