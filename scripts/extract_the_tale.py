"""Extract all open data from The Tale repositories (BSD-3-Clause) into data/the-tale/.

Parses source code with `ast` (nothing is executed):
  * every `records = (...)` enum in the-tale (rels DjangoEnum) -> enums/<module>.json
  * balance constants (game/balance/constants.py) with comments -> balance.json
  * lexicon keys (linguistics/lexicon/groups/*.py) -> lexicon_keys.json
  * questgen quest types -> questgen_quests.json
Copies raw files: docs/lore/*.csv, fixtures, tt_docs game design docs.

Usage: python3 -I scripts/extract_the_tale.py <dir containing the-tale, questgen, tt_docs, utg, deworld>
"""
import ast, json, os, re, shutil, sys

src = os.path.abspath(sys.argv[1])
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, 'data', 'the-tale')
TT = os.path.join(src, 'the-tale', 'src', 'the_tale', 'the_tale')
os.makedirs(out, exist_ok=True)

def dump(rel, obj):
    p = os.path.join(out, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
    json.dump(obj, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

def val(node):
    try:
        return ast.literal_eval(node)
    except Exception:
        return {'code': ast.unparse(node)}

# ---- enums ----
enums_total = 0
for dirpath, dirs, files in os.walk(TT):
    if '/tests' in dirpath or '/migrations' in dirpath: continue
    for f in files:
        if not f.endswith('.py'): continue
        path = os.path.join(dirpath, f)
        try: tree = ast.parse(open(path, encoding='utf-8').read())
        except Exception: continue
        found = {}
        for cls in [n for n in ast.walk(tree) if isinstance(n, ast.ClassDef)]:
            cols = [t.targets[0].id for t in cls.body if isinstance(t, ast.Assign) and isinstance(t.targets[0], ast.Name)
                    and isinstance(t.value, ast.Call) and 'Column' in ast.unparse(t.value.func)]
            for st in cls.body:
                if isinstance(st, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'records' for t in st.targets) \
                        and isinstance(st.value, (ast.Tuple, ast.List)):
                    recs = []
                    for r in st.value.elts:
                        if isinstance(r, (ast.Tuple, ast.List)):
                            vals = [val(e) for e in r.elts]
                            names = (['name', 'value'] + cols) if 'text' in cols else (['name', 'value', 'text'] + cols)
                            recs.append({(names[i] if i < len(names) else f'col{i}'): v for i, v in enumerate(vals)})
                    if recs:
                        found[cls.name] = recs; enums_total += len(recs)
        if found:
            rel = os.path.relpath(path, TT)[:-3].replace('/', '.')
            dump(f'enums/{rel}.json', found)

# ---- balance constants ----
bal = []
cpath = os.path.join(TT, 'game', 'balance', 'constants.py')
lines = open(cpath, encoding='utf-8').read().split('\n')
for node in ast.parse('\n'.join(lines)).body:
    if isinstance(node, (ast.Assign, ast.AnnAssign)):
        tgt = node.targets[0] if isinstance(node, ast.Assign) else node.target
        if isinstance(tgt, ast.Name):
            line = lines[node.lineno - 1]
            comment = line.split('#', 1)[1].strip() if '#' in line else ''
            bal.append({'name': tgt.id, 'expr': ast.unparse(node.value), 'comment': comment})
dump('balance.json', bal)

# ---- lexicon keys ----
keys = []
gdir = os.path.join(TT, 'linguistics', 'lexicon', 'groups')
for f in sorted(os.listdir(gdir)):
    if not f.endswith('.py') or f == '__init__.py': continue
    tree = ast.parse(open(os.path.join(gdir, f), encoding='utf-8').read())
    for n in ast.walk(tree):
        if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'KEYS' for t in n.targets):
            for r in n.value.elts:
                e = r.elts
                keys.append({'key': val(e[0]), 'id': val(e[1]), 'title': val(e[2]), 'group': f[:-3],
                             'description': val(e[4]),
                             'variables': [ast.unparse(x).replace('V.', '') for x in e[5].elts] if isinstance(e[5], (ast.List, ast.Tuple)) else [],
                             'restrictions': val(e[6]) if len(e) > 6 else None})
dump('lexicon_keys.json', keys)

# ---- questgen quests ----
quests = []
qdir = os.path.join(src, 'questgen', 'questgen', 'quests')
for f in sorted(os.listdir(qdir)):
    if not f.endswith('.py') or f in ('__init__.py',): continue
    text = open(os.path.join(qdir, f), encoding='utf-8').read()
    tree = ast.parse(text)
    for cls in [n for n in tree.body if isinstance(n, ast.ClassDef)]:
        info = {'file': f, 'class': cls.name, 'doc': ast.get_docstring(cls)}
        for st in cls.body:
            if isinstance(st, ast.Assign) and isinstance(st.targets[0], ast.Name) and st.targets[0].id in ('TYPE', 'TAGS'):
                info[st.targets[0].id.lower()] = val(st.value)
        info['markers'] = sorted(set(re.findall(r'OPTION_MARKERS\.([A-Z_]+)', text)))
        info['states'] = sorted(set(re.findall(r"uids\.[a-z_]+\(.*?\)|'([a-z_]+)'", text)) - {''})[:0]
        quests.append(info)
dump('questgen_quests.json', quests)

# ---- hero abilities (class constants) ----
abil = []
for f in ['battle.py', 'nonbattle.py', 'companions.py', 'attributes.py']:
    tree = ast.parse(open(os.path.join(TT, 'game', 'heroes', 'abilities', f), encoding='utf-8').read())
    for cls in [n for n in tree.body if isinstance(n, ast.ClassDef)]:
        d = {'id': cls.name, 'file': f}
        for st in cls.body:
            if isinstance(st, ast.Assign) and isinstance(st.targets[0], ast.Name) and st.targets[0].id.isupper():
                v = val(st.value)
                d[st.targets[0].id] = v['code'].split('.')[-1] if isinstance(v, dict) and 'relations.' in v['code'] else v
        if 'NAME' in d: abil.append(d)
dump('hero_abilities.json', abil)

# ---- raw copies ----
def copy(rel_src, rel_dst):
    s = os.path.join(src, rel_src)
    d = os.path.join(out, 'raw', rel_dst)
    if os.path.isdir(s):
        shutil.copytree(s, d, dirs_exist_ok=True)
    else:
        os.makedirs(os.path.dirname(d), exist_ok=True); shutil.copy2(s, d)
copy('the-tale/docs/lore', 'lore')
copy('the-tale/docs/Professions.xlsx', 'Professions.xlsx')
for fx in ['game/places/fixtures', 'game/persons/fixtures', 'game/map/fixtures', 'game/politic_power/fixtures', 'clans/fixtures']:
    copy(f'the-tale/src/the_tale/the_tale/{fx}', 'fixtures/' + fx.replace('/fixtures', '').replace('/', '_'))
copy('tt_docs/docs/source/game_designe', 'tt_docs/game_designe')
copy('tt_docs/docs/source/intro.rst', 'tt_docs/intro.rst')
for lic in ['the-tale', 'questgen', 'tt_docs', 'utg', 'deworld']:
    copy(f'{lic}/LICENSE', f'licenses/{lic}.LICENSE')
print('abilities:', len(abil)); print('enum records:', enums_total, '| balance consts:', len(bal), '| lexicon keys:', len(keys), '| quests:', len(quests))
