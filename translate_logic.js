/**
 * Pure, DOM-independent translation logic, settings normalization, and CSS builder.
 * Exposed as `globalThis.YTFTranslateLogic` in browsers/workers and via `module.exports` in Node.js.
 */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.YTFTranslateLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MIN_FONT_SIZE_PX = 10;
    const MAX_FONT_SIZE_PX = 22;

    const DEFAULT_SETTINGS = {
        focusYT: true,
        focusX: true,
        challengeDifficulty: 'default',
        enableX: true,
        enableYT: true,
        colorX: '#418b60',
        colorYT: '#418b60',
        sizeX: 16,
        sizeYT: 16,
        targetLang: 'ru'
    };

    /**
     * Normalizes challenge difficulty to 'default' or 'cursed'.
     * @param {string} value
     * @returns {'default' | 'cursed'}
     */
    function sanitizeDifficulty(value) {
        return value === 'cursed' ? 'cursed' : 'default';
    }

    const LANGUAGES = {
        af: 'Afrikaans', sq: 'Albanian', am: 'Amharic', ar: 'Arabic', hy: 'Armenian',
        az: 'Azerbaijani', eu: 'Basque', be: 'Belarusian', bn: 'Bengali', bs: 'Bosnian',
        bg: 'Bulgarian', ca: 'Catalan', ceb: 'Cebuano', ny: 'Chichewa', 'zh-CN': 'Chinese (Simp)',
        'zh-TW': 'Chinese (Trad)', co: 'Corsican', hr: 'Croatian', cs: 'Czech', da: 'Danish',
        nl: 'Dutch', en: 'English', eo: 'Esperanto', et: 'Estonian', tl: 'Filipino',
        fi: 'Finnish', fr: 'French', fy: 'Frisian', gl: 'Galician', ka: 'Georgian',
        de: 'German', el: 'Greek', gu: 'Gujarati', ht: 'Haitian Creole', ha: 'Hausa',
        haw: 'Hawaiian', iw: 'Hebrew', hi: 'Hindi', hmn: 'Hmong', hu: 'Hungarian',
        is: 'Icelandic', ig: 'Igbo', id: 'Indonesian', ga: 'Irish', it: 'Italian',
        ja: 'Japanese', jw: 'Javanese', kn: 'Kannada', kk: 'Kazakh', km: 'Khmer',
        rw: 'Kinyarwanda', ko: 'Korean', ku: 'Kurdish', ky: 'Kyrgyz', lo: 'Lao',
        la: 'Latin', lv: 'Latvian', lt: 'Lithuanian', lb: 'Luxembourgish', mk: 'Macedonian',
        mg: 'Malagasy', ms: 'Malay', ml: 'Malayalam', mt: 'Maltese', mi: 'Maori',
        mr: 'Marathi', mn: 'Mongolian', my: 'Myanmar', ne: 'Nepali', no: 'Norwegian',
        or: 'Odia', ps: 'Pashto', fa: 'Persian', pl: 'Polish', pt: 'Portuguese',
        pa: 'Punjabi', ro: 'Romanian', ru: 'Russian', sm: 'Samoan', gd: 'Scots Gaelic',
        sr: 'Serbian', st: 'Sesotho', sn: 'Shona', sd: 'Sindhi', si: 'Sinhala',
        sk: 'Slovak', sl: 'Slovenian', so: 'Somali', es: 'Spanish', su: 'Sundanese',
        sw: 'Swahili', sv: 'Swedish', tg: 'Tajik', ta: 'Tamil', tt: 'Tatar',
        te: 'Telugu', th: 'Thai', tr: 'Turkish', tk: 'Turkmen', uk: 'Ukrainian',
        ur: 'Urdu', ug: 'Uyghur', uz: 'Uzbek', vi: 'Vietnamese', cy: 'Welsh',
        xh: 'Xhosa', yi: 'Yiddish', yo: 'Yoruba', zu: 'Zulu'
    };

    /**
     * Clamps translation font size into a safe readable px range.
     * @param {number | string} value
     * @param {number} [fallback=13]
     * @returns {number}
     */
    function clampFontSize(value, fallback = DEFAULT_SETTINGS.sizeYT) {
        const num = Number(value);
        if (!Number.isFinite(num)) {
            return fallback;
        }
        return Math.min(MAX_FONT_SIZE_PX, Math.max(MIN_FONT_SIZE_PX, Math.round(num)));
    }

    /**
     * Validates and normalizes a 3- or 6-digit hex color string (with or without leading '#'),
     * returning a safe fallback if malformed.
     * @param {string} value
     * @param {string} fallback
     * @returns {string}
     */
    function sanitizeHexColor(value, fallback) {
        if (typeof value !== 'string') {
            return fallback;
        }
        const cleaned = value.trim().replace(/^#/, '');
        if (/^[0-9a-f]{6}$/i.test(cleaned)) {
            return `#${cleaned.toLowerCase()}`;
        }
        if (/^[0-9a-f]{3}$/i.test(cleaned)) {
            const expanded = cleaned.split('').map((ch) => ch + ch).join('');
            return `#${expanded.toLowerCase()}`;
        }
        return fallback;
    }

    /**
     * Converts a sanitized hex color string into HSV ({ h: 0..360, s: 0..1, v: 0..1 }).
     * @param {string} hex
     * @returns {{ h: number, s: number, v: number }}
     */
    function hexToHsv(hex) {
        const clean = sanitizeHexColor(hex, '#000000').slice(1);
        const r = parseInt(clean.slice(0, 2), 16) / 255;
        const g = parseInt(clean.slice(2, 4), 16) / 255;
        const b = parseInt(clean.slice(4, 6), 16) / 255;

        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const delta = max - min;

        let h = 0;
        if (delta > 0) {
            if (max === r) h = 60 * (((g - b) / delta) % 6);
            else if (max === g) h = 60 * ((b - r) / delta + 2);
            else h = 60 * ((r - g) / delta + 4);
        }
        if (h < 0) h += 360;

        const s = max === 0 ? 0 : delta / max;
        const v = max;
        return { h, s, v };
    }

    /**
     * Converts HSV ({ h: 0..360, s: 0..1, v: 0..1 }) into lowercase #rrggbb hex.
     * @param {number} h
     * @param {number} s
     * @param {number} v
     * @returns {string}
     */
    function hsvToHex(h, s, v) {
        const hue = ((Number(h) || 0) % 360 + 360) % 360;
        const sat = Math.min(1, Math.max(0, Number(s) || 0));
        const val = Math.min(1, Math.max(0, Number(v) || 0));

        const c = val * sat;
        const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
        const m = val - c;

        let r1 = 0;
        let g1 = 0;
        let b1 = 0;
        if (hue < 60) [r1, g1, b1] = [c, x, 0];
        else if (hue < 120) [r1, g1, b1] = [x, c, 0];
        else if (hue < 180) [r1, g1, b1] = [0, c, x];
        else if (hue < 240) [r1, g1, b1] = [0, x, c];
        else if (hue < 300) [r1, g1, b1] = [x, 0, c];
        else [r1, g1, b1] = [c, 0, x];

        const toHex = (n) =>
            Math.round((n + m) * 255)
                .toString(16)
                .padStart(2, '0');
        return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`;
    }

    /**
     * Checks if text contains meaningful translatable words beyond URLs, @handles, emojis, numbers, and punctuation.
     * @param {string} text
     * @returns {boolean}
     */
    function isValidTranslationText(text) {
        if (!text || typeof text !== 'string') {
            return false;
        }
        const stripped = text
            .replace(/https?:\/\/\S+/gi, ' ')
            .replace(/@[a-z0-9_]+/gi, ' ')
            .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\s\d\p{P}]+/gu, '')
            .trim();
        return stripped.length > 1;
    }

    /**
     * Splits oversized text (>1600 chars) on line/sentence/space boundaries so all
     * Google Translate calls use standard GET requests safely within URL length limits.
     * @param {string} text
     * @param {number} [maxLen=1600]
     * @returns {string[]}
     */
    function splitTextForTranslation(text, maxLen = 1600) {
        const clean = String(text || '').trim();
        if (!clean) return [];
        if (clean.length <= maxLen) return [clean];

        const chunks = [];
        let remaining = clean;
        while (remaining.length > maxLen) {
            const slice = remaining.slice(0, maxLen);
            let cut = slice.lastIndexOf('\n');
            if (cut < maxLen * 0.4) cut = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
            if (cut < maxLen * 0.4) cut = slice.lastIndexOf(' ');
            if (cut <= 0) cut = maxLen;
            else if (slice[cut] === '.' || slice[cut] === '!' || slice[cut] === '?') cut += 1;

            chunks.push(remaining.slice(0, cut).trim());
            remaining = remaining.slice(cut).trim();
        }
        if (remaining) chunks.push(remaining);
        return chunks.filter(Boolean);
    }

    /**
     * Parses the JSON array returned by translate.googleapis.com/translate_a/single.
     * @param {any} data
     * @returns {{ translation: string, detectedLang: string | null }}
     */
    function parseGoogleTranslateResponse(data) {
        if (!data || !Array.isArray(data[0])) {
            throw new Error('Invalid response format from translator');
        }
        const translation = data[0].map((item) => (item && item[0]) || '').join('');
        const detectedLang = typeof data[2] === 'string' ? data[2].toLowerCase() : null;
        return { translation, detectedLang };
    }

    /**
     * Determines whether a translated result is redundant (already in target language or identical).
     * @param {string} originalText
     * @param {string} translation
     * @param {string | null} detectedLang
     * @param {string} targetLang
     * @returns {boolean}
     */
    function shouldSkipTranslation(originalText, translation, detectedLang, targetLang) {
        const cleanTranslation = (translation || '').trim();
        if (!cleanTranslation) {
            return true;
        }
        const target = (targetLang || '').toLowerCase();
        const detected = (detectedLang || '').toLowerCase();
        const isSameLang =
            Boolean(detected) &&
            (target === detected || target.split('-')[0] === detected.split('-')[0]);
        const isIdentical =
            cleanTranslation.toLowerCase() === (originalText || '').trim().toLowerCase();
        return isSameLang || isIdentical;
    }

    /**
     * Builds the injected CSS rule for .custom-translation-block using sanitized color and font size.
     * @param {{ color: string, fontSizePx: number }} opts
     * @returns {string}
     */
    function buildTranslationCss(opts) {
        const color = sanitizeHexColor(opts?.color, DEFAULT_SETTINGS.colorYT);
        const fontSize = clampFontSize(opts?.fontSizePx, DEFAULT_SETTINGS.sizeYT);
        return `
            .custom-translation-block {
                margin-top: 5px !important;
                padding-top: 5px !important;
                border-top: 1px dashed rgba(128, 128, 128, 0.24) !important;
                color: ${color} !important;
                font-size: ${fontSize}px !important;
                line-height: 1.4 !important;
                display: block !important;
                opacity: 0.96;
                word-break: break-word;
                user-select: text;
            }
        `;
    }

    return {
        MIN_FONT_SIZE_PX,
        MAX_FONT_SIZE_PX,
        DEFAULT_SETTINGS,
        LANGUAGES,
        sanitizeDifficulty,
        clampFontSize,
        sanitizeHexColor,
        hexToHsv,
        hsvToHex,
        isValidTranslationText,
        splitTextForTranslation,
        parseGoogleTranslateResponse,
        shouldSkipTranslation,
        buildTranslationCss
    };
});
