import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { ListPlus, Plus, Trash2, Wallet, Wand2, X } from 'lucide-react';
import { BazaarCategory, BazaarEntry, BazaarItem, MessConfig, MessMember } from '../types';
import { addBazaarEntry, updateBazaarEntry } from '../lib/messService';
import { parseBazaarNoteLocally } from '../lib/noteParser';
import { formatCurrency, getTodayDateStr } from '../lib/i18n';

interface BazaarModalProps {
  open: boolean;
  onClose: () => void;
  mess: MessConfig;
  monthId: string;
  currentMember: MessMember | undefined;
  actor: User;
  editingEntry?: BazaarEntry | null;
}

type EntryMode = 'smart_note' | 'itemized' | 'quick_total';

const EMPTY_ROW = (): BazaarItem => ({ name: '', quantity: '', price: 0 });

export const BazaarModal: React.FC<BazaarModalProps> = ({
  open,
  onClose,
  mess,
  monthId,
  currentMember,
  actor,
  editingEntry,
}) => {
  const hasExistingItems = Boolean(editingEntry?.items && editingEntry.items.length > 0);
  const [mode, setMode] = useState<EntryMode>(
    editingEntry ? (hasExistingItems ? 'itemized' : 'quick_total') : 'smart_note',
  );

  const [date, setDate] = useState(editingEntry?.date || getTodayDateStr());
  const [category, setCategory] = useState<BazaarCategory>(
    editingEntry?.category || 'daily_bazaar',
  );

  // Quick total state
  const [quickAmount, setQuickAmount] = useState(
    editingEntry ? String(editingEntry.amount) : '',
  );
  const [quickNote, setQuickNote] = useState(editingEntry?.note || '');

  // Note identifier state
  const [rawNote, setRawNote] = useState('');

  // Itemized rows state
  const [items, setItems] = useState<BazaarItem[]>(
    hasExistingItems && editingEntry?.items
      ? editingEntry.items
      : [EMPTY_ROW(), EMPTY_ROW(), EMPTY_ROW()],
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const itemizedTotal = useMemo(() => {
    const sum = items.reduce((acc, item) => {
      const p = Number(item.price);
      return acc + (Number.isFinite(p) && p > 0 ? p : 0);
    }, 0);
    return Math.round(sum * 100) / 100;
  }, [items]);

  if (!open) return null;

  const actorName = currentMember?.displayName || actor.displayName || 'Member';

  const handleExtractNote = () => {
    if (!rawNote.trim()) {
      setError('Paste or type your bazaar notes first (e.g., Chicken: 1.75 kg, 250 taka).');
      return;
    }
    setError('');
    const parsed = parseBazaarNoteLocally(rawNote);
    if (parsed.length === 0) {
      setError(
        'Could not detect item + price on each line. Write one item per line like: "Chicken: 1.75 kg, 250 taka" or "রুই মাছ ২ কেজি ৪৮০ টাকা".',
      );
      return;
    }
    setItems(parsed);
    setMode('itemized');
  };

  const handleItemChange = (index: number, field: keyof BazaarItem, value: string) => {
    setItems((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        if (field === 'price') {
          return { ...row, price: Number(value) || 0 };
        }
        return { ...row, [field]: value };
      }),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    let finalAmount = 0;
    let finalNote = '';
    let finalItems: BazaarItem[] = [];

    if (mode === 'quick_total') {
      const num = Number(quickAmount);
      if (!Number.isFinite(num) || num <= 0) {
        setError('Please enter a valid bazaar amount greater than 0.');
        return;
      }
      if (!quickNote.trim()) {
        setError('Please list what was bought in the note so all members can verify this expense.');
        return;
      }
      finalAmount = num;
      finalNote = quickNote.trim();
    } else {
      const validRows = items
        .map((r) => ({
          name: r.name.trim(),
          quantity: r.quantity.trim() || '1 unit',
          price: Math.round((Number(r.price) || 0) * 100) / 100,
        }))
        .filter((r) => r.name.length > 0 && r.price > 0);

      if (validRows.length === 0) {
        setError(
          mode === 'smart_note'
            ? 'Click "Extract Items" first so your note items appear in the list.'
            : 'Add at least one item with a name and price greater than 0.',
        );
        return;
      }

      finalItems = validRows;
      finalAmount = Math.round(validRows.reduce((s, r) => s + r.price, 0) * 100) / 100;
      finalNote = validRows
        .map((r) => `${r.name}${r.quantity ? ` (${r.quantity})` : ''}`)
        .join(', ')
        .slice(0, 300);
    }

    setSubmitting(true);
    try {
      if (editingEntry) {
        await updateBazaarEntry({
          messId: mess.id,
          monthId,
          entryId: editingEntry.id,
          date,
          amount: finalAmount,
          note: finalNote,
          items: finalItems,
          category,
          status: editingEntry.status,
          actor,
          actorName,
        });
      } else {
        await addBazaarEntry({
          messId: mess.id,
          monthId,
          date,
          amount: finalAmount,
          note: finalNote,
          items: finalItems,
          category,
          actor,
          actorName,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save bazaar entry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl p-6 space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              {editingEntry ? 'Edit My Bazaar Entry' : 'Submit My Bazaar · আমার বাজার'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Submitting as <span className="font-semibold text-slate-700 dark:text-slate-200">{actorName}</span> · Self-only entry for {monthId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3 Entry Mode Switcher */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('smart_note');
              setError('');
            }}
            className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              mode === 'smart_note'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Note Identifier</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('itemized');
              setError('');
            }}
            className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              mode === 'itemized'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            <ListPlus className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Item by Item</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('quick_total');
              setError('');
            }}
            className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              mode === 'quick_total'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            <Wallet className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Quick Total</span>
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-sm text-rose-700 dark:text-rose-300">
            <p>{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Date
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as BazaarCategory)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="daily_bazaar">Daily Bazaar · দৈনিক বাজার</option>
                <option value="rice_oil_bulk">Rice & Oil Bulk · চাল/তেল</option>
                <option value="spices_gas">Spices & Extras · মসলা</option>
                <option value="other">Other · অন্যান্য</option>
              </select>
            </div>
          </div>

          {mode === 'smart_note' && (
            <div className="space-y-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5">
                  Paste or type your market note (one item per line, English or বাংলা)
                </label>
                <textarea
                  rows={5}
                  value={rawNote}
                  onChange={(e) => setRawNote(e.target.value)}
                  placeholder={`Chicken: 1.75 kg, 250 taka\nরুই মাছ ২ কেজি ৪৮০ টাকা\nPotato 3kg 120 tk\nDim 2 dozen 280`}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Instantly extracts item, weight/quantity, price, and calculates total—100% free &amp; offline.
                </p>
                <button
                  type="button"
                  disabled={!rawNote.trim()}
                  onClick={handleExtractNote}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  Extract Items
                </button>
              </div>
            </div>
          )}

          {mode === 'itemized' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Itemized List ({items.length}/40)
                </span>
                <span className="font-mono text-sm font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                  Total: {formatCurrency(itemizedTotal, mess.currency)}
                </span>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {items.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      maxLength={80}
                      value={row.name}
                      onChange={(e) => handleItemChange(idx, 'name', e.target.value)}
                      placeholder="Item (e.g. Chicken)"
                      className="col-span-5 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm"
                    />
                    <input
                      type="text"
                      maxLength={40}
                      value={row.quantity}
                      onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                      placeholder="1.75 kg"
                      className="col-span-3 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.price || ''}
                      onChange={(e) => handleItemChange(idx, 'price', e.target.value)}
                      placeholder="250"
                      className="col-span-3 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-mono tabular-nums text-right"
                    />
                    <button
                      type="button"
                      disabled={items.length <= 1}
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove item"
                      className="col-span-1 min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {items.length < 40 && (
                <button
                  type="button"
                  onClick={() => setItems((prev) => [...prev, EMPTY_ROW()])}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Another Item
                </button>
              )}
            </div>
          )}

          {mode === 'quick_total' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Total Amount ({mess.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  max="500000"
                  required
                  value={quickAmount}
                  onChange={(e) => setQuickAmount(e.target.value)}
                  placeholder="e.g., 850"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Items / Note (required for transparency)
                </label>
                <textarea
                  rows={2}
                  required
                  maxLength={300}
                  value={quickNote}
                  onChange={(e) => setQuickNote(e.target.value)}
                  placeholder="e.g., রুই মাছ ১ কেজি, আলু, পেঁয়াজ, তেল"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 resize-none"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {mode === 'itemized'
                ? `Auto-summed: ${formatCurrency(itemizedTotal, mess.currency)}`
                : 'Recorded strictly under your account'}
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              {mode !== 'smart_note' && (
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Saving...' : editingEntry ? 'Save Changes' : 'Submit Bazaar'}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
