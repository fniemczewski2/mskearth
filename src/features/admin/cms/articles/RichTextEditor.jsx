import { useEffect, useId, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';

import { cleanPastedHtml, isSafeHref, normalizeEditorHtml, normalizeHref } from './richText.js';

const HEADINGS = [3, 4, 5];

function ToolButton({ label, icon, text, active, disabled, onClick }) {
  return (
    <button
      type="button"
      className={`cms-toolBtn${active ? ' is-active' : ''}`}
      aria-label={label}
      title={label}
      aria-pressed={active === undefined ? undefined : Boolean(active)}
      disabled={disabled}
      // Klikniecie nie zabiera zaznaczenia z edytora.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon ? <i className={`bi ${icon}`} aria-hidden="true" /> : <span aria-hidden="true">{text}</span>}
    </button>
  );
}

ToolButton.propTypes = {
  label: PropTypes.string.isRequired,
  icon: PropTypes.string,
  text: PropTypes.string,
  active: PropTypes.bool,
  disabled: PropTypes.bool,
  onClick: PropTypes.func.isRequired,
};

/**
 * Edytor tresci artykulu (Tiptap). Wynik to HTML zgodny z sanitizeArticle.
 * Pasek: akapit, H3-H5, pogrubienie, link, linia pozioma, cofnij/ponow i widok HTML.
 * Schemat zachowuje tez elementy starszych tresci (h2, listy, cytaty, obrazy w tekscie).
 */
export default function RichTextEditor({ id, label, value, onChange, lang = 'pl', describedBy }) {
  const labelId = useId();
  const linkInputId = useId();
  const [sourceMode, setSourceMode] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const [linkError, setLinkError] = useState('');
  const lastEmitted = useRef(value);

  const editor = useEditor({
    // CSP (style-src 'self') blokuje <style> wstrzykiwany przez Tiptap; style sa w articles.css.
    injectCSS: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, ...HEADINGS] },
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          defaultProtocol: 'https',
          // target/rel ustawia sanitizeArticle przy wyswietlaniu.
          HTMLAttributes: { target: null, rel: null, class: null },
          isAllowedUri: (url) => isSafeHref(url),
        },
      }),
      Image.configure({ inline: false, allowBase64: false }),
    ],
    content: value || '',
    editorProps: {
      attributes: {
        id,
        class: 'cms-editorContent article-content',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        lang,
      },
      transformPastedHTML: cleanPastedHtml,
    },
    onUpdate: ({ editor: ed }) => {
      const html = normalizeEditorHtml(ed.getHTML());
      lastEmitted.current = html;
      onChange(html);
    },
  });

  // Zmiana wartosci z zewnatrz (inny artykul, przywrocony szkic) - bez petli z onUpdate.
  useEffect(() => {
    if (!editor || sourceMode) return;
    if ((value || '') === (lastEmitted.current || '')) return;
    lastEmitted.current = value || '';
    editor.commands.setContent(value || '', { emitUpdate: false });
  }, [editor, value, sourceMode]);

  const state = useEditorState({
    editor,
    selector: ({ editor: ed }) =>
      ed
        ? {
            paragraph: ed.isActive('paragraph'),
            h3: ed.isActive('heading', { level: 3 }),
            h4: ed.isActive('heading', { level: 4 }),
            h5: ed.isActive('heading', { level: 5 }),
            bold: ed.isActive('bold'),
            link: ed.isActive('link'),
            canUndo: ed.can().undo(),
            canRedo: ed.can().redo(),
          }
        : null,
  });

  const openLink = () => {
    if (!editor) return;
    setLinkValue(editor.getAttributes('link').href ?? '');
    setLinkError('');
    setLinkOpen(true);
  };

  const applyLink = () => {
    const href = normalizeHref(linkValue);
    if (!isSafeHref(href)) {
      setLinkError('Podaj adres zaczynający się od https://, mailto:, tel: albo / (strona w serwisie).');
      return;
    }
    const chain = editor.chain().focus();
    if (editor.state.selection.empty && !editor.isActive('link')) {
      // Bez zaznaczenia wstawiamy sam adres jako tekst linku.
      chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
    } else {
      chain.extendMarkRange('link').setLink({ href }).run();
    }
    setLinkOpen(false);
  };

  const removeLink = () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    setLinkOpen(false);
  };

  const toggleSource = () => {
    if (sourceMode && editor) {
      lastEmitted.current = value || '';
      editor.commands.setContent(value || '', { emitUpdate: false });
      // Schemat edytora mogl odrzucic czesc HTML - zapisujemy to, co faktycznie zostalo.
      const html = normalizeEditorHtml(editor.getHTML());
      if (html !== (value || '')) {
        lastEmitted.current = html;
        onChange(html);
      }
    }
    setLinkOpen(false);
    setSourceMode((v) => !v);
  };

  const off = !editor || sourceMode;

  return (
    <div className="cms-editor">
      <span id={labelId} className="cms-label">
        {label}
      </span>

      <div className="cms-toolbar" role="toolbar" aria-label={`Formatowanie: ${label}`}>
        <ToolButton
          label="Akapit"
          text="P"
          active={state?.paragraph}
          disabled={off}
          onClick={() => editor.chain().focus().setParagraph().run()}
        />
        {HEADINGS.map((level) => (
          <ToolButton
            key={level}
            label={`Nagłówek ${level}`}
            text={`H${level}`}
            active={state?.[`h${level}`]}
            disabled={off}
            onClick={() => editor.chain().focus().toggleHeading({ level }).run()}
          />
        ))}
        <ToolButton
          label="Pogrubienie (Ctrl+B)"
          icon="bi-type-bold"
          active={state?.bold}
          disabled={off}
          onClick={() => editor.chain().focus().toggleBold().run()}
        />
        <ToolButton
          label="Link"
          icon="bi-link-45deg"
          active={state?.link}
          disabled={off}
          onClick={openLink}
        />
        <ToolButton
          label="Linia pozioma"
          icon="bi-hr"
          disabled={off}
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
        />
        <span className="cms-toolSep" aria-hidden="true" />
        <ToolButton
          label="Cofnij (Ctrl+Z)"
          icon="bi-arrow-counterclockwise"
          disabled={off || !state?.canUndo}
          onClick={() => editor.chain().focus().undo().run()}
        />
        <ToolButton
          label="Ponów (Ctrl+Y)"
          icon="bi-arrow-clockwise"
          disabled={off || !state?.canRedo}
          onClick={() => editor.chain().focus().redo().run()}
        />
        <ToolButton
          label={sourceMode ? 'Wróć do edytora' : 'Edytuj HTML'}
          icon="bi-code-slash"
          active={sourceMode}
          disabled={!editor}
          onClick={toggleSource}
        />
      </div>

      {linkOpen && !sourceMode && (
        <div className="cms-linkForm">
          <label className="sr-only" htmlFor={linkInputId}>
            Adres linku
          </label>
          <input
            id={linkInputId}
            className="cms-input"
            type="text"
            inputMode="url"
            placeholder="https://… lub /pl/…"
            value={linkValue}
            autoFocus
            aria-invalid={linkError ? 'true' : undefined}
            aria-describedby={linkError ? `${linkInputId}-err` : undefined}
            onChange={(e) => setLinkValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyLink();
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setLinkOpen(false);
                editor.commands.focus();
              }
            }}
          />
          <button type="button" className="cms-btn" onClick={applyLink}>
            Zastosuj
          </button>
          {state?.link && (
            <button type="button" className="cms-btn" onClick={removeLink}>
              Usuń link
            </button>
          )}
          <button
            type="button"
            className="cms-btn"
            onClick={() => {
              setLinkOpen(false);
              editor.commands.focus();
            }}
          >
            Anuluj
          </button>
          {linkError && (
            <p id={`${linkInputId}-err`} className="cms-fieldError" role="alert">
              {linkError}
            </p>
          )}
        </div>
      )}

      {sourceMode ? (
        <textarea
          className="cms-textarea cms-editorSource"
          aria-labelledby={labelId}
          spellCheck="false"
          value={value}
          onChange={(e) => {
            lastEmitted.current = e.target.value;
            onChange(e.target.value);
          }}
        />
      ) : (
        <EditorContent editor={editor} />
      )}
    </div>
  );
}

RichTextEditor.propTypes = {
  id: PropTypes.string,
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  lang: PropTypes.string,
  describedBy: PropTypes.string,
};
