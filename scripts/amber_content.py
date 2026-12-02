"""Amber Tails original content (artifacts, companions, hero abilities, companion traits, cards, collection).

Ids, order, levels, slots, effects and balance numbers come from the ported The Tale data
(BSD-3-Clause, see NOTICE.md); names and texts are replaced with our own from data/amber/*.json.
Called from scripts/build_tale_data.py right before tale.ts is written.
"""
import csv, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def A(name): return json.load(open(os.path.join(ROOT, 'data', 'amber', name + '.json'), encoding='utf-8'))
POW_NAME = {1.0: 'физическая', 0.75: 'ближе к физике', 0.5: 'равновесие', 0.25: 'ближе к магии', 0.0: 'магическая'}


def apply(abil, mobs, artifacts, companions, comp_eff, cards, coll, slots, rarity_names):
    """Mutates the build structures in place; returns extra TS exports and writes artifacts/companions lore JSON."""
    # hero/monster abilities: by id
    for k, v in A('abilities').items():
        abil[k]['name'], abil[k]['desc'] = v['name'], v['text']

    # artifacts: by index; MOBS[i][4] keeps pointing at the same indices
    arts = A('artifacts'); assert len(arts) == len(artifacts)
    art_renames = {}
    for a, n in zip(artifacts, arts):
        if a[0] != n['name']: art_renames[a[0]] = n['name']
        a[0] = n['name']

    # companion traits: keys are stored in saves, so we export old->new renames for migrate()
    traits = A('companion_abilities'); assert set(traits) == set(comp_eff), set(comp_eff) ^ set(traits)
    trait_renames = {old: v['name'] for old, v in traits.items() if old != v['name']}
    new_eff = {traits[old]['name']: {**e, 'desc': traits[old]['text']} for old, e in comp_eff.items()}
    comp_eff.clear(); comp_eff.update(new_eff)

    comps = A('companions'); assert len(comps) == len(companions)
    for c, n in zip(companions, comps):
        c[0] = n['name']
        c[4] = [traits[x]['name'] for x in c[4]]

    for c, n in zip(cards, A('cards')):
        c['title'] = n['title']; c['flavor'] = n['text']

    col = A('collection'); assert len(col) == len(coll)
    for x, n in zip(coll, col):
        x['Книга'], x['Раздел'], x['Название'], x['Текст'] = n['book'], n['section'], n['title'], n['text']

    # encyclopedia JSON for artifacts and companions (abilities/cards/collection are dumped by build_tale_data.py)
    pub = os.path.join(ROOT, 'public', 'lore')
    drops = {}
    for m in mobs:
        for i in m[4]: drops.setdefault(i, []).append(m[0])
    json.dump([{'name': a[0], 'level': str(a[1]), 'type': slots[a[2]], 'power': POW_NAME.get(a[3], 'равновесие'),
                'mobs': ', '.join(drops.get(i, [])), 'text': n['text'], 'author': '', 'url': ''}
               for i, (a, n) in enumerate(zip(artifacts, arts))],
              open(os.path.join(pub, 'artifacts.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    src = list(csv.DictReader(open(os.path.join(ROOT, 'data', 'the-tale', 'raw', 'lore', 'companions.csv'), encoding='utf-8')))
    assert len(src) == len(companions)
    json.dump([{'name': c[0], 'rarity': rarity_names[c[1]], 'type': c[2], 'archetype': s['Архетип'], 'health': str(c[3]),
                'abilities': ', '.join(c[4]), 'text': n['text'], 'author': '', 'url': ''}
               for c, s, n in zip(companions, src, comps)],
              open(os.path.join(pub, 'companions.json'), 'w', encoding='utf-8'), ensure_ascii=False)

    def ts(name, val, typ=''): return f'export const {name}{typ} = {json.dumps(val, ensure_ascii=False)};\n'
    return ("// old -> new names, used by migrate() to rename items and traits in existing saves\n"
            + ts('ARTIFACT_RENAMES', art_renames, ': Record<string, string>')
            + ts('COMPANION_TRAIT_RENAMES', trait_renames, ': Record<string, string>'))
