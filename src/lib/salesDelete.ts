import { requireSupabase } from './supabase';
import { extractErrorMessage } from './format';

export type SalesDeleteKind = 'sale' | 'quote' | 'order';

export const DELETE_PERMISSION_SQL = `do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'invoices', 'invoice_items', 'payments',
    'quotes', 'quote_items',
    'orders', 'order_items'
  ] loop
    execute format('drop policy if exists "allow_auth_delete_%s" on public.%I', tbl, tbl);
    execute format('create policy "allow_auth_delete_%s" on public.%I for delete to authenticated using (true)', tbl, tbl);
  end loop;
end $$;

create or replace function public.delete_sales_document(p_kind text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_kind = 'sale' then
    update public.orders set invoice_id = null where invoice_id = p_id;
    update public.quotes set converted_invoice_id = null where converted_invoice_id = p_id;
    delete from public.payments where invoice_id = p_id;
    delete from public.invoice_items where invoice_id = p_id;
    delete from public.invoices where id = p_id;
  elsif p_kind = 'quote' then
    update public.invoices set quote_id = null where quote_id = p_id;
    delete from public.quote_items where quote_id = p_id;
    delete from public.quotes where id = p_id;
  elsif p_kind = 'order' then
    update public.invoices set order_id = null where order_id = p_id;
    delete from public.order_items where order_id = p_id;
    delete from public.orders where id = p_id;
  else
    raise exception 'Invalid document kind: %', p_kind;
  end if;
end;
$$;

grant execute on function public.delete_sales_document(text, uuid) to authenticated;`;

export class DeletePermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeletePermissionError';
  }
}

export function isDeletePermissionError(err: unknown): boolean {
  if (err instanceof DeletePermissionError) return true;
  const msg = extractErrorMessage(err).toLowerCase();
  return (
    msg.includes('database permissions') ||
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('42501')
  );
}

function isMissingRpcError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: string; message?: string; status?: number };
  const code = String(obj.code || '');
  const msg = String(obj.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    obj.status === 404 ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

function wrapDeleteError(err: unknown, fallbackLabel: string): never {
  const msg = extractErrorMessage(err);
  const lower = msg.toLowerCase();
  if (
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('42501')
  ) {
    throw new DeletePermissionError(
      `Database permission is blocking deleting this ${fallbackLabel}. Run the SQL permission snippet in Supabase SQL Editor.`
    );
  }
  throw err instanceof Error ? err : new Error(msg);
}

export async function deleteSalesDocument(kind: SalesDeleteKind, id: string): Promise<void> {
  const sb = requireSupabase();

  const { error: rpcErr } = await sb.rpc('delete_sales_document', {
    p_kind: kind,
    p_id: id,
  });

  if (!rpcErr) {
    return;
  }

  if (!isMissingRpcError(rpcErr)) {
    wrapDeleteError(rpcErr, kind);
  }

  if (kind === 'sale') {
    const { error: ordErr } = await sb.from('orders').update({ invoice_id: null }).eq('invoice_id', id);
    if (ordErr) wrapDeleteError(ordErr, 'sale');

    const { error: quoteErr } = await sb
      .from('quotes')
      .update({ converted_invoice_id: null })
      .eq('converted_invoice_id', id);
    if (quoteErr) wrapDeleteError(quoteErr, 'sale');

    const { error: payErr } = await sb.from('payments').delete().eq('invoice_id', id);
    if (payErr) wrapDeleteError(payErr, 'sale');

    const { error: itemsErr } = await sb.from('invoice_items').delete().eq('invoice_id', id);
    if (itemsErr) wrapDeleteError(itemsErr, 'sale');

    const { data, error } = await sb.from('invoices').delete().eq('id', id).select('id');
    if (error) wrapDeleteError(error, 'sale');
    if (!data || data.length === 0) {
      throw new DeletePermissionError(
        'Database permission is blocking deleting this sale/invoice. Run the SQL permission snippet in Supabase SQL Editor.'
      );
    }
    return;
  }

  if (kind === 'quote') {
    const { error: invErr } = await sb.from('invoices').update({ quote_id: null }).eq('quote_id', id);
    if (invErr) wrapDeleteError(invErr, 'quote');

    const { error: itemsErr } = await sb.from('quote_items').delete().eq('quote_id', id);
    if (itemsErr) wrapDeleteError(itemsErr, 'quote');

    const { data, error } = await sb.from('quotes').delete().eq('id', id).select('id');
    if (error) wrapDeleteError(error, 'quote');
    if (!data || data.length === 0) {
      throw new DeletePermissionError(
        'Database permission is blocking deleting this quote. Run the SQL permission snippet in Supabase SQL Editor.'
      );
    }
    return;
  }

  const { error: invErr } = await sb.from('invoices').update({ order_id: null }).eq('order_id', id);
  if (invErr) wrapDeleteError(invErr, 'order');

  const { error: itemsErr } = await sb.from('order_items').delete().eq('order_id', id);
  if (itemsErr) wrapDeleteError(itemsErr, 'order');

  const { data, error } = await sb.from('orders').delete().eq('id', id).select('id');
  if (error) wrapDeleteError(error, 'order');
  if (!data || data.length === 0) {
    throw new DeletePermissionError(
      'Database permission is blocking deleting this order. Run the SQL permission snippet in Supabase SQL Editor.'
    );
  }
}
