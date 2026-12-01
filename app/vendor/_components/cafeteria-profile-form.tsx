'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError, patchJson } from '@/lib/client-api';

/**
 * The cafeteria's public name and one-liner, exactly as students see them in
 * the cafeteria list. A live preview shows the student's view while typing.
 */
export function CafeteriaProfileForm({
  initialName,
  initialDescription,
}: {
  initialName: string;
  initialDescription: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(
    initialDescription === 'Campus cafeteria' ? '' : initialDescription,
  );
  const [saving, setSaving] = useState(false);
  const changed = name.trim() !== initialName || (description.trim() || 'Campus cafeteria') !== initialDescription;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await patchJson('/api/vendor/profile', { name: name.trim(), description: description.trim() });
      toast.success('Saved. Students now see the new name.');
      router.refresh();
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="cafeteria-name">Cafeteria name</Label>
        <Input
          id="cafeteria-name"
          value={name}
          onChange={(event) => setName(event.target.value.slice(0, 60))}
          placeholder="e.g. COICT Main Cafeteria"
          required
          minLength={3}
        />
        <p className="text-xs text-ink-muted">Use the name on your sign, not a person&apos;s name.</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="cafeteria-description">What you serve or where you are</Label>
        <Input
          id="cafeteria-description"
          value={description}
          onChange={(event) => setDescription(event.target.value.slice(0, 90))}
          placeholder="e.g. Rice, chips and juice · Block B ground floor"
        />
      </div>

      <div>
        <p className="eyebrow mb-1.5">Students see</p>
        <div className="flex min-h-14 items-center gap-3 rounded-2xl border border-navy/[0.08] bg-white px-3.5 py-3 shadow-card">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-50 text-gold-600">
            <Store className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-navy">
              {name.trim() || 'Your cafeteria name'}
            </span>
            <span className="block truncate text-xs text-ink-muted">
              {description.trim() || 'Campus cafeteria'}
            </span>
          </span>
        </div>
      </div>

      <Button type="submit" loading={saving} disabled={saving || !changed || name.trim().length < 3}>
        Save
      </Button>
    </form>
  );
}
