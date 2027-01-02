/** Local backup tools. A preview or file selection never changes shopper data.
 * adapters.getLookup() and adapters.setLookup(allowed) manage the installation-wide online store lookup setting. */
export function mountData(root, { repository, shopperId, adapters = {} }) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const make = (tag, text, parent) => {
    const node = doc.createElement(tag);
    if (text != null) node.textContent = text;
    parent?.append(node);
    return node;
  };
  const panel = make('section');
  panel.className = 'checkout places wallet';
  make('h1', 'Local data', panel);
  make('p', 'Backups include this shopper’s cards, stores, offers, history and travel goals. Keep them in a private location.', panel);
  const lookupLabel = make('label', null, panel);
  const lookupBox = make('input', null, lookupLabel);
  lookupBox.type = 'checkbox';
  lookupLabel.append(' Online store lookup (Overture Maps and OpenStreetMap)');
  make('p', 'TapWise loads nearby Overture Maps tiles from this site, revealing your approximate area to the host. When needed, it sends rounded coordinates to OpenStreetMap (overpass-api.de).', panel);
  const attribution = make('p', 'Place data: Overture Maps Foundation and contributors; © OpenStreetMap contributors. ', panel);
  const credits = make('a', 'Sources and licenses', attribution);
  credits.href = new URL('../../../overture-credits.html', import.meta.url).href;
  lookupBox.checked = adapters.getLookup?.() === true;
  lookupBox.addEventListener('change', () => adapters.setLookup?.(lookupBox.checked));
  const exportButton = make('button', 'Export shopper backup', panel);
  const label = make('label', 'Open a shopper backup', panel);
  const file = make('input', null, label);
  file.type = 'file';
  file.accept = '.json,application/json';
  const restore = make('button', 'Replace this shopper’s data', panel);
  restore.disabled = true;
  const erase = make('button', 'Erase this shopper’s data', panel);
  const status = make('p', null, panel);
  status.setAttribute('role', 'status');
  let preview = null;
  root.replaceChildren(panel);

  exportButton.addEventListener('click', async () => {
    try {
      const backup = await repository.backup(shopperId);
      const content = new view.File([JSON.stringify(backup, null, 2)], 'tapwise-backup.json', { type: 'application/json' });
      if (view.navigator.canShare?.({ files: [content] })) await view.navigator.share({ files: [content] });
      else {
        const url = view.URL.createObjectURL(content);
        const link = make('a');
        link.href = url;
        link.download = content.name;
        link.click();
        view.setTimeout(() => view.URL.revokeObjectURL(url), 1000);
      }
      status.textContent = 'Backup prepared.';
    } catch (error) { status.textContent = error.name === 'AbortError' ? 'Backup canceled.' : 'Could not export the backup.'; }
  });

  file.addEventListener('change', async () => {
    preview = null;
    restore.disabled = true;
    if (!file.files[0]) return;
    const chosen = file.files[0];
    try {
      if (chosen.size > 5_000_000) throw new Error('This backup is too large.');
      const backup = repository.preview(await chosen.text());
      if (file.files[0] !== chosen) return;
      if (backup.shopperId !== shopperId) throw new Error('Select the original shopper before restoring this backup.');
      const data = backup.state;
      preview = backup;
      status.textContent = `Backup preview: ${data.profile?.cards.length ?? 0} cards, ${data.stores.length} stores, ${data.offers.length} offers and ${data.purchases.length} purchases.`;
      restore.disabled = false;
    } catch (error) { status.textContent = error.message; }
  });

  async function replaceData(backup) {
    const question = backup ? 'Replace this shopper’s current data with the selected backup?' : 'Erase this shopper’s local data? This cannot be undone without a backup.';
    if (!view.confirm(question)) return;
    erase.disabled = restore.disabled = true;
    try {
      const { revision } = await repository.read(shopperId);
      if (backup) await repository.restore(shopperId, revision, backup);
      else await repository.erase(shopperId, revision);
      status.textContent = backup ? 'Backup restored. Recheck your arrival and watch files.' : 'Shopper data erased. Remove any exported files from Files separately.';
      preview = null;
      file.value = '';
    } catch {
      status.textContent = 'Another edit may have changed local data. Reopen this screen and retry.';
    } finally { erase.disabled = false; restore.disabled = preview === null; }
  }
  restore.addEventListener('click', () => { if (preview) void replaceData(preview); });
  erase.addEventListener('click', () => void replaceData(null));
  return () => panel.remove();
}
