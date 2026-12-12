import { useState } from 'react';
import { Calculator, Copy, Delete, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';

/**
 * Safe recursive-descent arithmetic parser supporting +, -, *, /, %, parentheses, and decimals.
 * Never uses eval or new Function.
 */
function safeEvaluateArithmetic(rawExpr: string): number | null {
  const cleaned = rawExpr.replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
  if (!cleaned) return null;
  if (!/^[0-9+\-*/.%()]+$/.test(cleaned)) return null;

  let pos = 0;

  const parseExpression = (): number => {
    let val = parseTerm();
    while (pos < cleaned.length) {
      const ch = cleaned[pos];
      if (ch === '+') {
        pos += 1;
        val += parseTerm();
      } else if (ch === '-') {
        pos += 1;
        val -= parseTerm();
      } else {
        break;
      }
    }
    return val;
  };

  const parseTerm = (): number => {
    let val = parseFactor();
    while (pos < cleaned.length) {
      const ch = cleaned[pos];
      if (ch === '*') {
        pos += 1;
        val *= parseFactor();
      } else if (ch === '/') {
        pos += 1;
        const divisor = parseFactor();
        if (divisor === 0) throw new Error('Division by zero');
        val /= divisor;
      } else if (ch === '%') {
        pos += 1;
        const mod = parseFactor();
        if (mod === 0) throw new Error('Division by zero');
        val %= mod;
      } else {
        break;
      }
    }
    return val;
  };

  const parseFactor = (): number => {
    if (pos < cleaned.length && cleaned[pos] === '+') {
      pos += 1;
      return parseFactor();
    }
    if (pos < cleaned.length && cleaned[pos] === '-') {
      pos += 1;
      return -parseFactor();
    }
    if (pos < cleaned.length && cleaned[pos] === '(') {
      pos += 1;
      const inner = parseExpression();
      if (cleaned[pos] !== ')') throw new Error('Unbalanced parentheses');
      pos += 1;
      return inner;
    }

    const start = pos;
    let dots = 0;
    while (pos < cleaned.length && (/[0-9]/.test(cleaned[pos]) || cleaned[pos] === '.')) {
      if (cleaned[pos] === '.') dots += 1;
      if (dots > 1) throw new Error('Invalid number');
      pos += 1;
    }
    if (pos === start) throw new Error('Unexpected token');
    const num = Number(cleaned.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Invalid number');
    return num;
  };

  try {
    const res = parseExpression();
    if (pos !== cleaned.length || !Number.isFinite(res)) return null;
    return Math.round((res + Number.EPSILON) * 1_000_000) / 1_000_000;
  } catch {
    return null;
  }
}

export function CalculatorPopup() {
  const { t } = useLanguage();
  const { showToast } = useToast();
  const prefersReduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [expr, setExpr] = useState('');
  const [result, setResult] = useState<string>('0');

  const livePreview = expr ? safeEvaluateArithmetic(expr) : 0;

  const appendChar = (ch: string) => {
    setExpr((prev) => {
      if (prev.length >= 40) return prev;
      const ops = ['+', '-', '×', '÷', '%'];
      const last = prev.slice(-1);
      if (ops.includes(ch) && ops.includes(last)) {
        return prev.slice(0, -1) + ch;
      }
      return prev + ch;
    });
  };

  const handleEquals = () => {
    if (!expr.trim()) return;
    const val = safeEvaluateArithmetic(expr);
    if (val === null) {
      setResult('Error');
      return;
    }
    const str = String(val);
    setResult(str);
    setExpr(str);
  };

  const handleClear = () => {
    setExpr('');
    setResult('0');
  };

  const handleBackspace = () => {
    setExpr((prev) => prev.slice(0, -1));
  };

  const handleCopy = async () => {
    const valueToCopy = livePreview !== null && expr ? String(livePreview) : result;
    try {
      await navigator.clipboard.writeText(valueToCopy);
      showToast(t.calculator.copied, 'success');
    } catch {
      // ignore clipboard error
    }
  };

  const keys: { label: string; type?: 'op' | 'eq' | 'clear' | 'back'; onClick: () => void }[] = [
    { label: t.calculator.clear, type: 'clear', onClick: handleClear },
    { label: '(', type: 'op', onClick: () => appendChar('(') },
    { label: ')', type: 'op', onClick: () => appendChar(')') },
    { label: '÷', type: 'op', onClick: () => appendChar('÷') },
    { label: '7', onClick: () => appendChar('7') },
    { label: '8', onClick: () => appendChar('8') },
    { label: '9', onClick: () => appendChar('9') },
    { label: '×', type: 'op', onClick: () => appendChar('×') },
    { label: '4', onClick: () => appendChar('4') },
    { label: '5', onClick: () => appendChar('5') },
    { label: '6', onClick: () => appendChar('6') },
    { label: '-', type: 'op', onClick: () => appendChar('-') },
    { label: '1', onClick: () => appendChar('1') },
    { label: '2', onClick: () => appendChar('2') },
    { label: '3', onClick: () => appendChar('3') },
    { label: '+', type: 'op', onClick: () => appendChar('+') },
    { label: '0', onClick: () => appendChar('0') },
    { label: '.', onClick: () => appendChar('.') },
    { label: '⌫', type: 'back', onClick: handleBackspace },
    { label: '=', type: 'eq', onClick: handleEquals },
  ];

  return (
    <div className="calc-fab-wrap no-print">
      <AnimatePresence>
        {open && (
          <motion.div
            className="calc-popup"
            role="dialog"
            aria-label={t.calculator.title}
            initial={prefersReduced ? false : { opacity: 0, y: 12, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.95 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBlockEnd: 8,
              }}
            >
              <span style={{ fontWeight: 700, fontSize: 14 }}>{t.calculator.title}</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="icon-circle-btn icon-circle-btn-sm"
                  aria-label={t.calculator.copyResult}
                  onClick={() => void handleCopy()}
                >
                  <Copy size={14} />
                </button>
                <button
                  type="button"
                  className="icon-circle-btn icon-circle-btn-sm"
                  aria-label={t.common.close}
                  onClick={() => setOpen(false)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="calc-display">
              <div
                className="caption tabular-nums"
                style={{ minHeight: 18, overflow: 'hidden', textOverflow: 'ellipsis' }}
              >
                {expr || '0'}
              </div>
              <div
                className="tabular-nums"
                style={{ fontSize: 22, fontWeight: 800, color: 'var(--ink)' }}
              >
                {livePreview !== null && expr ? String(livePreview) : result}
              </div>
            </div>

            <div className="calc-keys-grid">
              {keys.map((k) => (
                <button
                  key={k.label}
                  type="button"
                  className={`calc-key ${
                    k.type === 'op' ? 'is-op' : k.type === 'eq' ? 'is-eq' : ''
                  }`}
                  onClick={k.onClick}
                  aria-label={k.type === 'back' ? 'Backspace' : k.label}
                >
                  {k.type === 'back' ? <Delete size={16} /> : k.label}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <button
        type="button"
        className="calc-fab-btn"
        aria-label={t.calculator.title}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <X size={20} /> : <Calculator size={20} />}
      </button>
    </div>
  );
}
