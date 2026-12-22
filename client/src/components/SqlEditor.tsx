import React, { useEffect, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { sql, PostgreSQL } from '@codemirror/lang-sql';
import { autocompletion, type CompletionContext, startCompletion, closeBrackets } from '@codemirror/autocomplete';
import { syntaxHighlighting, HighlightStyle, bracketMatching } from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import type { AutocompletePayload, ThemeId } from '../types';
import type { ExplainGutterAnnotation } from '../utils/analyticsUtils';
import { getThemeDef } from '../theme/themes';
import { getSqlSuggestions } from '../utils/sqlAutocomplete';

interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  onRun: (selectedOrFull: string) => void;
  onFormat?: () => void;
  onSave?: () => void;
  onExplain?: (selectedOrFull: string) => void;
  autocompleteMeta: AutocompletePayload | null;
  explainAnnotations?: ExplainGutterAnnotation[];
  themeId: ThemeId;
  fontSize?: number;
  readOnly?: boolean;
}

export const SqlEditor: React.FC<SqlEditorProps> = ({
  value,
  onChange,
  onRun,
  onFormat,
  onSave,
  onExplain,
  autocompleteMeta,
  explainAnnotations = [],
  themeId,
  fontSize = 13,
  readOnly = false,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompRef = useRef(new Compartment());
  const readOnlyCompRef = useRef(new Compartment());
  const metaRef = useRef<AutocompletePayload | null>(autocompleteMeta);
  const callbacksRef = useRef({ onChange, onRun, onFormat, onSave, onExplain });

  metaRef.current = autocompleteMeta;
  callbacksRef.current = { onChange, onRun, onFormat, onSave, onExplain };

  const buildEditorTheme = (id: ThemeId, fSize: number) => {
    const def = getThemeDef(id);
    const hl = HighlightStyle.define([
      { tag: t.keyword, color: def.sqlKeyword, fontWeight: '600' },
      { tag: [t.string, t.special(t.string)], color: def.sqlString },
      { tag: [t.number, t.integer, t.float], color: def.sqlNumber },
      { tag: t.comment, color: def.sqlComment, fontStyle: 'italic' },
      { tag: [t.typeName, t.standard(t.typeName)], color: def.sqlType },
      { tag: [t.operator, t.punctuation], color: def.textSecondary },
      { tag: t.function(t.variableName), color: def.secondary },
    ]);

    const uiTheme = EditorView.theme(
      {
        '&': {
          height: '100%',
          backgroundColor: def.surfaceBg,
          color: def.textPrimary,
          fontSize: `${fSize}px`,
          fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
        },
        '.cm-content': {
          caretColor: def.primary,
          padding: '8px 0',
        },
        '.cm-scroller': {
          overflow: 'auto',
          fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
          lineHeight: '1.52',
        },
        '.cm-gutters': {
          backgroundColor: def.canvasBg,
          color: def.textSecondary,
          borderRight: `1px solid ${def.borderColor}`,
          userSelect: 'none',
        },
        '.cm-activeLine': {
          backgroundColor: def.mode === 'dark' ? 'rgba(56, 189, 248, 0.06)' : 'rgba(3, 105, 161, 0.05)',
        },
        '.cm-activeLineGutter': {
          backgroundColor: def.mode === 'dark' ? 'rgba(56, 189, 248, 0.1)' : 'rgba(3, 105, 161, 0.08)',
          color: def.textPrimary,
        },
        '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
          backgroundColor: def.mode === 'dark' ? 'rgba(56, 189, 248, 0.24) !important' : 'rgba(3, 105, 161, 0.18) !important',
        },
        '.cm-tooltip.cm-tooltip-autocomplete': {
          backgroundColor: def.elevatedBg,
          border: `1px solid ${def.borderColor}`,
          borderRadius: '6px',
          boxShadow: def.mode === 'dark' ? '0 10px 28px rgba(0,0,0,0.45)' : '0 8px 24px rgba(15,23,42,0.12)',
          overflow: 'hidden',
          fontSize: '12px',
          fontFamily: '"JetBrains Mono", ui-monospace, monospace',
        },
        '.cm-tooltip-autocomplete ul li': {
          padding: '3px 10px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
        },
        '.cm-tooltip-autocomplete ul li[aria-selected]': {
          backgroundColor: def.mode === 'dark' ? 'rgba(56, 189, 248, 0.2)' : 'rgba(3, 105, 161, 0.12)',
          color: def.textPrimary,
        },
        '.cm-completionDetail': {
          marginLeft: 'auto',
          color: def.textSecondary,
          fontSize: '11px',
          fontStyle: 'normal',
        },
        '.cm-completionLabel': {
          fontWeight: 500,
        },
      },
      { dark: def.mode === 'dark' },
    );

    return [uiTheme, syntaxHighlighting(hl)];
  };

  useEffect(() => {
    if (!hostRef.current) return;

    const getSelectionOrDoc = (view: EditorView): string => {
      const sel = view.state.selection.main;
      if (!sel.empty) {
        return view.state.sliceDoc(sel.from, sel.to);
      }
      return view.state.doc.toString();
    };

    const pgCompletionSource = (context: CompletionContext) => {
      const docText = context.state.doc.toString();
      const { from, options } = getSqlSuggestions(docText, context.pos, metaRef.current);
      if (options.length === 0) return null;
      if (from === context.pos && !context.explicit && !docText.slice(0, context.pos).endsWith('.')) {
        return null;
      }
      return {
        from,
        options: options.map((opt) => ({
          label: opt.label,
          type: opt.type === 'table' ? 'class' : opt.type === 'column' ? 'property' : opt.type === 'view' ? 'interface' : opt.type,
          detail: opt.detail,
          info: opt.info,
          apply: opt.apply,
          boost: opt.boost,
        })),
        validFor: /^[A-Za-z0-9_$]*$/,
      };
    };

    const customKeys = keymap.of([
      {
        key: 'Mod-Enter',
        run: (view) => {
          callbacksRef.current.onRun(getSelectionOrDoc(view));
          return true;
        },
      },
      {
        key: 'Mod-Shift-f',
        run: () => {
          callbacksRef.current.onFormat?.();
          return true;
        },
      },
      {
        key: 'Mod-s',
        run: () => {
          callbacksRef.current.onSave?.();
          return true;
        },
      },
      {
        key: 'Mod-Shift-e',
        run: (view) => {
          callbacksRef.current.onExplain?.(getSelectionOrDoc(view));
          return true;
        },
      },
      {
        key: 'Ctrl-Space',
        run: startCompletion,
      },
      indentWithTab,
    ]);

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        history(),
        bracketMatching(),
        closeBrackets(),
        highlightSelectionMatches(),
        sql({ dialect: PostgreSQL }),
        autocompletion({
          override: [pgCompletionSource],
          activateOnTyping: true,
          maxRenderedOptions: 40,
        }),
        customKeys,
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        themeCompRef.current.of(buildEditorTheme(themeId, fontSize)),
        readOnlyCompRef.current.of(EditorState.readOnly.of(readOnly)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            callbacksRef.current.onChange(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []); // mount once

  // Sync external value changes (tab switches, format SQL, sample query load)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  // Sync theme & font size dynamically
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompRef.current.reconfigure(buildEditorTheme(themeId, fontSize)),
    });
  }, [themeId, fontSize]);

  // Sync read-only flag
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompRef.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
      <div
        ref={hostRef}
        data-testid="sql-editor"
        style={{ width: '100%', flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' }}
      />
      {explainAnnotations.length > 0 && (
        <div
          data-testid="explain-gutter-heatmap"
          style={{
            padding: '4px 10px',
            borderTop: '1px solid rgba(251, 191, 36, 0.45)',
            backgroundColor: 'rgba(251, 191, 36, 0.08)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px',
            fontSize: '11px',
            fontFamily: '"JetBrains Mono", monospace',
          }}
        >
          {explainAnnotations.map((a, idx) => (
            <span
              key={idx}
              title={a.suggestion ? `Suggested: ${a.suggestion}` : a.message}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                color: a.severity === 'error' ? '#f87171' : '#fbbf24',
              }}
            >
              <strong>L{a.lineNumber}</strong> · {a.message}
              {a.suggestion && <code style={{ opacity: 0.9 }}>→ {a.suggestion}</code>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
