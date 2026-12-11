const DB_NAME = 'cardvault_db';
const DB_VERSION = 1;
const STORE_NAME = 'cards';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('name', 'name', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open database'));
  });
}

export function sortCardsAZ(cards) {
  return [...cards].sort((a, b) =>
    (a.name || '').localeCompare(b.name || '', undefined, {
      sensitivity: 'base',
      numeric: true
    })
  );
}

export async function getAllCards() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();

    req.onsuccess = () => resolve(sortCardsAZ(req.result || []));
    req.onerror = () => reject(req.error || new Error('Failed to load cards'));
    tx.oncomplete = () => db.close();
  });
}

export async function saveCard(card) {
  const db = await openDatabase();
  const now = Date.now();
  const record = {
    id: card.id || (crypto.randomUUID ? crypto.randomUUID() : `card_${now}_${Math.random().toString(36).slice(2, 8)}`),
    name: (card.name || '').trim(),
    notes: (card.notes || '').trim(),
    frontImage: card.frontImage || '',
    frontThumb: card.frontThumb || card.frontImage || '',
    backImage: card.backImage || '',
    backThumb: card.backThumb || card.backImage || '',
    createdAt: card.createdAt || now,
    updatedAt: now
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(record);

    req.onsuccess = () => resolve(record);
    req.onerror = () => reject(req.error || new Error('Failed to save card'));
    tx.oncomplete = () => db.close();
  });
}

export async function deleteCard(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to delete card'));
    tx.oncomplete = () => db.close();
  });
}

export async function importCards(cards) {
  if (!Array.isArray(cards)) {
    throw new Error('Invalid backup format');
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    let count = 0;

    for (const item of cards) {
      if (!item || typeof item.name !== 'string') continue;
      const now = Date.now();
      store.put({
        id: item.id || `card_${now}_${count}`,
        name: item.name.trim(),
        notes: typeof item.notes === 'string' ? item.notes.trim() : '',
        frontImage: typeof item.frontImage === 'string' ? item.frontImage : '',
        frontThumb: typeof item.frontThumb === 'string' ? item.frontThumb : (item.frontImage || ''),
        backImage: typeof item.backImage === 'string' ? item.backImage : '',
        backThumb: typeof item.backThumb === 'string' ? item.backThumb : (item.backImage || ''),
        createdAt: item.createdAt || now,
        updatedAt: item.updatedAt || now
      });
      count += 1;
    }

    tx.oncomplete = () => {
      db.close();
      resolve(count);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to import cards'));
    };
  });
}
