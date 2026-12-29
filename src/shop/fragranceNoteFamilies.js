export const FRAGRANCE_NOTE_FAMILIES = [
  {
    id: 'fresh-citrus',
    title: 'Fresh & Citrus',
    subtitle: 'Bright, crisp and uplifting',
    image: 'https://images.unsplash.com/photo-1547514701-42782101795e?auto=format&fit=crop&w=900&q=78',
    terms: ['bergamot', 'lemon', 'orange', 'citrus', 'pear', 'lychee', 'tea', 'neroli', 'raspberry']
  },
  {
    id: 'floral',
    title: 'Floral',
    subtitle: 'Soft, expressive and elegant',
    image: 'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=900&q=78',
    terms: ['rose', 'jasmine', 'peony', 'magnolia', 'lily', 'violet', 'iris', 'freesia', 'blossom', 'flower', 'orris']
  },
  {
    id: 'spiced-aromatic',
    title: 'Spiced & Aromatic',
    subtitle: 'Vibrant, textured and distinctive',
    image: 'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=900&q=78',
    terms: ['saffron', 'cardamom', 'pepper', 'nutmeg', 'coriander', 'ginger', 'anise', 'thyme', 'clove', 'cinnamon', 'spice']
  },
  {
    id: 'woods-oud',
    title: 'Woods & Oud',
    subtitle: 'Deep, grounding and magnetic',
    image: 'https://images.unsplash.com/photo-1511497584788-876760111969?auto=format&fit=crop&w=900&q=78',
    terms: ['oud', 'wood', 'cedar', 'birch', 'patchouli', 'vetiver', 'driftwood', 'oakmoss', 'cashmeran', 'sandalwood', 'suede']
  },
  {
    id: 'amber-warmth',
    title: 'Amber & Warmth',
    subtitle: 'Rich, smooth and enveloping',
    image: 'https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=900&q=78',
    terms: ['amber', 'vanilla', 'tonka', 'musk', 'benzoin', 'incense', 'labdanum', 'tobacco', 'cacao', 'honey', 'leather', 'resin', 'frankincense', 'prune']
  }
];

const NOTE_PHASES = [
  { key: 'top', label: 'Top Notes' },
  { key: 'heart', label: 'Heart Notes' },
  { key: 'base', label: 'Base Notes' }
];

const cleanNotes = (value) => (Array.isArray(value) ? value : [])
  .filter((note) => typeof note === 'string' && note.trim())
  .map((note) => note.trim());

export function getProductNotesForFamily(product, familyId) {
  const family = FRAGRANCE_NOTE_FAMILIES.find((item) => item.id === familyId);
  if (!family) return [];

  return NOTE_PHASES.map((phase) => ({
    key: phase.key,
    label: phase.label,
    notes: cleanNotes(product?.notes?.[phase.key]).filter((note) => {
      const value = note.toLocaleLowerCase();
      return family.terms.some((term) => value.includes(term));
    })
  })).filter((phase) => phase.notes.length > 0);
}

export function getProductsForNoteFamily(products, familyId) {
  return (Array.isArray(products) ? products : [])
    .map((product) => ({
      product,
      phases: getProductNotesForFamily(product, familyId)
    }))
    .filter((item) => item.phases.length > 0);
}

export function getUniqueNotesForFamily(products, familyId) {
  const seen = new Set();
  const notes = [];
  getProductsForNoteFamily(products, familyId).forEach(({ phases }) => {
    phases.forEach(({ notes: phaseNotes }) => {
      phaseNotes.forEach((note) => {
        const key = note.toLocaleLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          notes.push(note);
        }
      });
    });
  });
  return notes;
}
