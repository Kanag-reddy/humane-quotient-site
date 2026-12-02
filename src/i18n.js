import { useEffect, useRef } from 'react';
import { EXTRA_TRANSLATIONS, EXTRA_TRANSLATION_TEMPLATES } from './i18n-extra';

const LANGUAGES = [
  ['en', 'English'],
  ['hi', 'हिन्दी'],
  ['te', 'తెలుగు'],
  ['ta', 'தமிழ்'],
  ['kn', 'ಕನ್ನಡ'],
  ['ml', 'മലയാളം'],
  ['bn', 'বাংলা'],
  ['es', 'Español']
];

let dictionary = null;
let currentLanguage = sessionStorage.getItem('huq_language') || 'en';
let languageLoadId = 0;

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

function normalize(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

/* Templates such as 'Page {n}' are split once per language into their fixed text and placeholder names.
   Matching walks the fixed pieces with indexOf, so it is linear in the text length. (A regular expression with
   several lazy wildcards could backtrack for minutes on long, nearly matching markup and freeze the page.) */
const templateCache = {};
function compiledTemplates(language) {
  if (!templateCache[language]) {
    templateCache[language] = (EXTRA_TRANSLATION_TEMPLATES[language] || []).map(([source, target]) => {
      const pieces = normalize(source).split(/\{([a-zA-Z0-9_]+)\}/);
      return {
        parts: pieces.filter((_, index) => index % 2 === 0),
        names: pieces.filter((_, index) => index % 2 === 1),
        target
      };
    });
  }
  return templateCache[language];
}

function matchTemplate(parts, text) {
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (parts.length === 1) return text === first ? [] : null;
  if (!text.startsWith(first) || !text.endsWith(last) || text.length < first.length + last.length) return null;
  const end = text.length - last.length;
  const values = [];
  let cursor = first.length;
  for (let index = 1; index < parts.length - 1; index++) {
    const piece = parts[index];
    const found = piece ? text.indexOf(piece, cursor) : cursor;
    if (found < 0 || found > end) return null;
    values.push(text.slice(cursor, found));
    cursor = found + piece.length;
  }
  if (cursor > end) return null;
  values.push(text.slice(cursor, end));
  // a placeholder stands for plain words or numbers, never for markup: otherwise a short template such as
  // '{average} out of 5, {response}' would match the HTML of a whole section and stop it being translated
  if (values.some((value) => value.includes('<') || value.includes('>'))) return null;
  return values;
}

function lookupTranslation(text, depth = 0) {
  const normalized = normalize(text);
  const extraTranslation = EXTRA_TRANSLATIONS[currentLanguage]?.[normalized];
  if (extraTranslation !== undefined) return extraTranslation;

  const translated = dictionary?.[hash(normalized)];
  if (translated !== undefined) return translated;

  const templates = compiledTemplates(currentLanguage);
  for (const { parts, names, target } of templates) {
    const captured = matchTemplate(parts, normalized);
    if (!captured) continue;

    return target.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name) => {
      const value = captured[names.indexOf(name)] || '';
      const valueTranslation = dictionary?.[hash(normalize(value))]
        || EXTRA_TRANSLATIONS[currentLanguage]?.[normalize(value)];
      if (valueTranslation !== undefined) return valueTranslation;

      // a value can itself be a templated phrase, e.g. 'closest to “Sometimes”' inside a longer sentence
      if (depth < 3 && value && value.length < normalized.length && /[A-Za-z]{2}/.test(value)) {
        const nested = lookupTranslation(value, depth + 1);
        if (nested !== undefined) return nested;
      }

      // lower-cased names ('harmony', 'social justice') are stored as 'Harmony' / 'Social Justice'
      const capitalized = value.charAt(0).toUpperCase() + value.slice(1);
      const titleCased = value.replace(/(^|\s)(\S)/g, (_, space, letter) => space + letter.toUpperCase());
      const capitalizedTranslation = dictionary?.[hash(normalize(capitalized))]
        || EXTRA_TRANSLATIONS[currentLanguage]?.[normalize(capitalized)]
        || dictionary?.[hash(normalize(titleCased))]
        || EXTRA_TRANSLATIONS[currentLanguage]?.[normalize(titleCased)];
      return capitalizedTranslation
        ? capitalizedTranslation.charAt(0).toLowerCase() + capitalizedTranslation.slice(1)
        : value;
    });
  }
  return undefined;
}

export function useLanguage() {
  // Keep the source records through React StrictMode's development effect replay.
  const translationStateRef = useRef(null);
  if (!translationStateRef.current) {
    translationStateRef.current = {
      records: new WeakMap(),
      markupRecords: new WeakMap(),
      translatedMarkup: new WeakSet(),
      attributeRecords: new WeakMap()
    };
  }

  useEffect(() => {
    const { records, markupRecords, translatedMarkup, attributeRecords } = translationStateRef.current;
    const attrs = ['alt', 'aria-description', 'aria-label', 'placeholder', 'title'];

    const hasMatchingChildren = (target, source) => {
      const targetChildren = Array.from(target.childNodes);
      const sourceChildren = Array.from(source.childNodes);
      let targetIndex = 0;
      let sourceIndex = 0;
      while (targetIndex < targetChildren.length || sourceIndex < sourceChildren.length) {
        const targetRun = [];
        const sourceRun = [];
        while (targetChildren[targetIndex]?.nodeType === Node.TEXT_NODE) targetRun.push(targetChildren[targetIndex++]);
        while (sourceChildren[sourceIndex]?.nodeType === Node.TEXT_NODE) sourceRun.push(sourceChildren[sourceIndex++]);
        if (!!targetRun.length !== !!sourceRun.length) return false;
        if (targetIndex === targetChildren.length && sourceIndex === sourceChildren.length) return true;
        if (targetIndex >= targetChildren.length || sourceIndex >= sourceChildren.length) return false;
        if (!hasMatchingMarkup(targetChildren[targetIndex++], sourceChildren[sourceIndex++])) return false;
      }
      return true;
    };

    const hasMatchingMarkup = (target, source) => {
      if (target.nodeType !== source.nodeType) return false;
      if (target.nodeType === Node.ELEMENT_NODE && target.tagName !== source.tagName) return false;
      return hasMatchingChildren(target, source);
    };

    const copyMarkupText = (target, source) => {
      const targetChildren = Array.from(target.childNodes);
      const sourceChildren = Array.from(source.childNodes);
      let targetIndex = 0;
      let sourceIndex = 0;
      while (targetIndex < targetChildren.length || sourceIndex < sourceChildren.length) {
        const targetRun = [];
        const sourceRun = [];
        while (targetChildren[targetIndex]?.nodeType === Node.TEXT_NODE) targetRun.push(targetChildren[targetIndex++]);
        while (sourceChildren[sourceIndex]?.nodeType === Node.TEXT_NODE) sourceRun.push(sourceChildren[sourceIndex++]);
        if (targetRun.length) {
          const record = records.get(targetRun[0]);
          const original = record && targetRun[0].nodeValue === record.translated
            ? record.original
            : targetRun.map((node) => node.nodeValue).join('');
          const translated = sourceRun.map((node) => node.nodeValue).join('');
          records.set(targetRun[0], { original, translated });
          targetRun.forEach((node, index) => {
            const value = index === 0 ? translated : '';
            if (node.nodeValue !== value) node.nodeValue = value;
            if (index > 0) records.set(node, { original: '', translated: '' });
          });
        }
        if (targetIndex < targetChildren.length && sourceIndex < sourceChildren.length) {
          copyMarkupText(targetChildren[targetIndex++], sourceChildren[sourceIndex++]);
        }
      }
    };

    const copyMatchingMarkup = (element, source) => {
      if (!hasMatchingChildren(element, source)) return false;
      copyMarkupText(element, source);
      return true;
    };

    const applyMarkup = (element, html) => {
      const template = document.createElement('template');
      template.innerHTML = html;
      return copyMatchingMarkup(element, template.content);
    };

    const translateAttribute = (element, attr) => {
      if (!element.hasAttribute(attr)) return;
      let elementRecords = attributeRecords.get(element);
      if (!elementRecords) {
        elementRecords = new Map();
        attributeRecords.set(element, elementRecords);
      }

      const current = element.getAttribute(attr);
      let record = elementRecords.get(attr);
      if (!record || current !== record.translated) {
        record = { original: current, translated: current };
        elementRecords.set(attr, record);
      }
      const translated = lookupTranslation(record.original);
      const leading = record.original.match(/^\s*/)[0];
      const trailing = record.original.match(/\s*$/)[0];
      const wanted = translated === undefined
        ? record.original
        : leading + translated + trailing;
      if (current !== wanted) element.setAttribute(attr, wanted);
      record.translated = wanted;
    };

    const isInsideTranslatedMarkup = (node) => {
      let parent = node.nodeType === Node.ELEMENT_NODE ? node.parentElement : node.parentElement;
      while (parent) {
        const record = markupRecords.get(parent);
        if (record && translatedMarkup.has(parent) && parent.innerHTML === record.translated) return true;
        parent = parent.parentElement;
      }
      return false;
    };

    const translateNode = (node) => {
      if (node.nodeType === Node.ELEMENT_NODE && node.closest('[translate="no"]')) return;
      if (node.nodeType === Node.TEXT_NODE && node.parentElement?.closest('[translate="no"]')) return;
      if (node.nodeType === Node.ELEMENT_NODE) attrs.forEach((attr) => translateAttribute(node, attr));
      if (isInsideTranslatedMarkup(node)) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const current = node.nodeValue;
        let record = records.get(node);
        if (!record || current !== record.translated) {
          record = { original: current, translated: current };
          records.set(node, record);
        }
        const { original } = record;
        const leading = original.match(/^\s*/)[0];
        const trailing = original.match(/\s*$/)[0];
        const translated = lookupTranslation(original);
        const wanted = translated === undefined ? original : leading + translated + trailing;
        if (current !== wanted) {
          record.translated = wanted;
          node.nodeValue = wanted;
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;

      const currentMarkup = node.innerHTML;
      let markupRecord = markupRecords.get(node);
      if (!markupRecord || currentMarkup !== markupRecord.translated) {
        if (markupRecord) translatedMarkup.delete(node);
        markupRecord = { original: currentMarkup, translated: currentMarkup };
        markupRecords.set(node, markupRecord);
      }
      const translatedMarkupText = lookupTranslation(markupRecord.original);
      if (translatedMarkupText !== undefined && translatedMarkupText !== markupRecord.original) {
        const template = document.createElement('template');
        template.innerHTML = translatedMarkupText;
        if (copyMatchingMarkup(node, template.content)) {
          markupRecord.translated = node.innerHTML;
          translatedMarkup.add(node);
          return;
        }
      }
      if (translatedMarkup.has(node) && node.innerHTML === markupRecord.translated) {
        applyMarkup(node, markupRecord.original);
        markupRecord.translated = node.innerHTML;
        translatedMarkup.delete(node);
      }
      node.childNodes.forEach(translateNode);
    };

    const restoreTranslations = (node) => {
      if (node.nodeType === Node.ELEMENT_NODE && node.closest('[translate="no"]')) return;
      if (node.nodeType === Node.TEXT_NODE && node.parentElement?.closest('[translate="no"]')) return;

      if (node.nodeType === Node.TEXT_NODE) {
        const record = records.get(node);
        if (record && node.nodeValue === record.translated) {
          record.translated = record.original;
          if (node.nodeValue !== record.original) node.nodeValue = record.original;
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;

      const elementRecords = attributeRecords.get(node);
      if (elementRecords) {
        elementRecords.forEach((record, attr) => {
          if (node.getAttribute(attr) === record.translated) {
            if (node.getAttribute(attr) !== record.original) node.setAttribute(attr, record.original);
            record.translated = record.original;
          }
        });
      }

      const markupRecord = markupRecords.get(node);
      if (markupRecord && translatedMarkup.has(node)) {
        if (node.innerHTML === markupRecord.translated) {
          applyMarkup(node, markupRecord.original);
          markupRecord.translated = node.innerHTML;
        }
      }
      translatedMarkup.delete(node);
      node.childNodes.forEach(restoreTranslations);
    };

    const translateDocument = () => {
      restoreTranslations(document.body);
      translateNode(document.body);
    };
    const observer = new MutationObserver((changes) => {
      changes.forEach((change) => {
        if (change.type === 'attributes') {
          if (!change.target.closest('[translate="no"]')) translateAttribute(change.target, change.attributeName);
          return;
        }

        if (change.type === 'characterData') {
          const translatedParent = change.target.parentElement?.closest('[translate="no"]');
          if (!translatedParent) translateNode(change.target);
          return;
        }

        if (change.target.nodeType === Node.ELEMENT_NODE) translateNode(change.target);
        change.addedNodes.forEach(translateNode);
      });
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: attrs
    });
    window.addEventListener('huq-language-change', translateDocument);
    return () => {
      observer.disconnect();
      window.removeEventListener('huq-language-change', translateDocument);
    };
  }, []);
}

export async function setLanguage(code) {
  const next = LANGUAGES.some(([value]) => value === code) ? code : 'en';
  const loadId = ++languageLoadId;
  currentLanguage = next;
  dictionary = null;
  sessionStorage.setItem('huq_language', next);
  document.documentElement.lang = next;
  document.documentElement.dataset.script = {
    hi: 'deva', te: 'telu', ta: 'taml', kn: 'knda', ml: 'mlym', bn: 'beng'
  }[next] || 'latin';
  window.dispatchEvent(new CustomEvent('huq-language-change', { detail: { code: next } }));
  if (next !== 'en') {
    try {
      const response = await fetch(`/i18n/${next}.json`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const nextDictionary = await response.json();
      if (loadId === languageLoadId && next === currentLanguage) dictionary = nextDictionary;
    } catch (error) {
      if (loadId === languageLoadId && next === currentLanguage) {
        console.warn(`Could not load ${next} translations.`, error);
      }
    }
  }
  if (loadId === languageLoadId && next === currentLanguage) {
    window.dispatchEvent(new CustomEvent('huq-language-change', { detail: { code: next } }));
  }
}

export function getLanguage() {
  return currentLanguage || sessionStorage.getItem('huq_language') || 'en';
}

export { LANGUAGES };
