#!/usr/bin/env python3
"""Builds the utg dictionary for Amber Tails: every form of every word the game texts need.

    pip install pymorphy3 pymorphy3-dicts-ru
    python3 -I scripts/build_lexicon.py            # writes api/_lib/lexicon_data.ts and data/lexicon-review.txt

Words come from:
  * names in api/_lib/tale.ts (monsters, their loot, artifacts, companions), api/_lib/world_data.ts (cities),
    api/_lib/setting.ts (races) — whole phrases are inflected by their head noun («Шлем из панциря облачного краба»);
  * dictionary words used in api/_lib/phrases.ts templates ([пал|hero], [монета|coins], [он|hero]...).
Forms are laid out in utg order (the same keys as api/_lib/utg/words.ts computes; scripts/test-lexicon.ts checks).
Russian morphology by pymorphy3 (MIT) with OpenCorpora dictionaries (CC BY-SA).
"""
import json
import os
import re
import sys

import pymorphy3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
M = pymorphy3.MorphAnalyzer()

# ---------- utg form keys (mirror of api/_lib/utg/relations.ts + words.ts) ----------
RECORDS = {
    'CASE': ['им', 'рд', 'дт', 'вн', 'тв', 'пр'], 'ANIMALITY': ['од', 'но'], 'NUMBER': ['ед', 'мн'],
    'GENDER': ['мр', 'ср', 'жр'], 'VERB_FORM': ['инф', 'изъяв', 'пов'], 'TIME': ['прш', 'нст', 'буд'],
    'PERSON': ['1л', '2л', '3л'], 'GRADE': ['пол', 'сравн', 'прев'], 'NOUN_FORM': ['нс', 'счт'],
    'ADJECTIVE_FORM': ['полнприл', 'крприл'], 'PARTICIPLE_FORM': ['полнприч', 'крприч'], 'PREPOSITION_FORM': ['осн', 'алт', 'спц'],
}
SCHEMA = {
    'сущ': ['NOUN_FORM', 'NUMBER', 'CASE'],
    'прил': ['ADJECTIVE_FORM', 'GRADE', 'ANIMALITY', 'NUMBER', 'CASE', 'GENDER'],
    'мест': ['ANIMALITY', 'NUMBER', 'CASE', 'GENDER'],
    'гл': ['VERB_FORM', 'TIME', 'NUMBER', 'PERSON', 'GENDER'],
    'прич': ['PARTICIPLE_FORM', 'TIME', 'ANIMALITY', 'NUMBER', 'CASE', 'GENDER'],
    'предл': ['PREPOSITION_FORM'],
}
RESTRICTIONS = {
    'сущ': {'мн': ['GENDER']},
    'прил': {'мн': ['GENDER'], 'отн': ['GRADE'], 'прит': ['GRADE'], 'крприл': ['CASE', 'ANIMALITY', 'GRADE'],
             'сравн': ['NUMBER', 'CASE', 'GENDER', 'ANIMALITY']},
    'мест': {'мн': ['GENDER']},
    'гл': {'инф': ['TIME', 'PERSON', 'NUMBER', 'GENDER'], 'пов': ['TIME', 'GENDER'], 'мн': ['GENDER'], 'прш': ['PERSON'],
           'нст': ['GENDER'], 'буд': ['GENDER']},
    'прич': {'мн': ['GENDER'], 'крприч': ['TIME', 'VOICE', 'CASE', 'ANIMALITY']},
    'предл': {},
}
RESTRICTED_PARTS = {'сущ': [{'счт', 'ед'}], 'гл': [{'пов', '3л'}, {'пов', '1л', 'ед'}]}


def _keys(left, right, restr):
    if not right:
        yield []
        return
    central, rest = right[0], right[1:]
    for used in left:
        if used is not None and central in restr.get(used, ()):
            for tail in _keys(left + [None], rest, restr):
                yield [None] + tail
            return
    for rec in RECORDS[central]:
        for tail in _keys(left + [rec], rest, restr):
            yield [rec] + tail


def keys(wtype):
    schema = SCHEMA[wtype]
    out = []
    for k in _keys([], schema, RESTRICTIONS[wtype]):
        if any(p.issubset(set(k)) for p in RESTRICTED_PARTS.get(wtype, ())):
            continue
        out.append(dict((rel, v) for rel, v in zip(schema, k) if v is not None))
    return out


# ---------- pymorphy helpers ----------
CASES = {'им': 'nomn', 'рд': 'gent', 'дт': 'datv', 'вн': 'accs', 'тв': 'ablt', 'пр': 'loct'}
GENDERS = {'мр': 'masc', 'ср': 'neut', 'жр': 'femn'}


def inflect(p, gram):
    r = p.inflect(set(g for g in gram if g))
    return r.word if r else None


def keep_case(src, dst):
    """copy capitalization of the source word to the inflected one"""
    if src[:1].isupper():
        return dst[:1].upper() + dst[1:]
    return dst


# ---------- noun phrases ----------
WORD_RE = re.compile(r"[А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)*")

# words pymorphy gets wrong in our names: word -> forced parse filter
OVERRIDES = {}


def noun_parse(token, prefer_anim=False):
    parses = M.parse(token.lower())
    if prefer_anim:
        parses = sorted(parses, key=lambda p: 0 if p.tag.animacy == 'anim' else 1)
    good = [p for p in parses if p.tag.POS == 'NOUN' and ('nomn' in p.tag) and 'Name' not in p.tag and 'Surn' not in p.tag and 'Patr' not in p.tag]
    if not good:
        good = [p for p in parses if p.tag.POS == 'NOUN' and 'nomn' in p.tag]
    return good[0] if good else None


def adj_parse(token, gender, number):
    for p in M.parse(token.lower()):
        if p.tag.POS in ('ADJF', 'PRTF') and 'nomn' in p.tag and (number in p.tag) and (number == 'plur' or gender in p.tag):
            return p
    return None


def analyze_phrase(text, animate=False):
    """head noun parse and the list of tokens with their role"""
    tokens = [(m.start(), m.end(), m.group(0)) for m in WORD_RE.finditer(text)]
    head = None
    for i, (_, _, tok) in enumerate(tokens):
        parts = tok.split('-')
        p = noun_parse(parts[0], animate)
        if p is None:
            continue
        # «Пьяный пассажир»: a word that can be an adjective before another noun is not the head
        nxt = tokens[i + 1][2] if i + 1 < len(tokens) else None
        if nxt and '-' not in tok and any(x.tag.POS in ('ADJF', 'PRTF') and 'nomn' in x.tag for x in M.parse(tok.lower())) \
                and noun_parse(nxt.split('-')[0]) is not None and text[tokens[i][1]:tokens[i + 1][0]].strip() == '':
            continue
        head = (i, p)
        break
    return tokens, head


class Phrase:
    def __init__(self, text, animate=False):
        self.text = text
        self.tokens, self.head = analyze_phrase(text, animate)
        if self.head is None:
            self.gender, self.anim, self.plural = 'masc', 'anim', False
            return
        p = self.head[1]
        self.plural = 'plur' in p.tag or 'Pltm' in p.tag
        self.gender = p.tag.gender or 'masc'
        self.anim = p.tag.animacy or 'inan'
        for part in self.tokens[self.head[0]][2].split('-')[1:]:
            pp = noun_parse(part)
            if pp is not None and pp.tag.animacy == 'anim':
                self.anim = 'anim'
        if animate:
            self.anim = 'anim'
        self.adjs = {}
        for i in range(len(self.tokens)):
            if i == self.head[0]:
                continue
            if i > self.head[0] and text[self.tokens[i - 1][1]:self.tokens[i][0]].strip() != ',':
                continue
            a = adj_parse(self.tokens[i][2], self.gender, 'plur' if self.plural else 'sing')
            if a is not None:
                self.adjs[i] = a

    def form(self, case, plural, countable=False):
        if self.head is None:
            return self.text
        number = 'plur' if (plural or self.plural) else 'sing'
        hi, hp = self.head
        out, last = [], 0
        for i, (s, e, tok) in enumerate(self.tokens):
            new = tok
            if i == hi:
                parts = tok.split('-')
                res = []
                for j, part in enumerate(parts):
                    pp = hp if j == 0 else noun_parse(part, self.anim == 'anim')
                    if pp is None:
                        res.append(part)
                        continue
                    w = None
                    if case == 'accs' and self.anim == 'anim' and (number == 'plur' or self.gender == 'masc') and pp.tag.animacy != 'anim':
                        w = inflect(pp, {'gent', number})  # an animated thing: «встретил Самоходного сейфа»
                    if countable and case == 'gent' and number == 'plur':
                        r = pp.make_agree_with_number(5)
                        w = r.word if r else None
                    w = w or inflect(pp, {CASES_R[case], number})
                    if w is None:
                        ap = next((x for x in M.parse(part.lower()) if x.tag.POS == 'ADJF' and 'nomn' in x.tag), None)
                        g = {case, number} | ({self.gender} if number == 'sing' else set())
                        w = (inflect(ap, g) if ap else None) or part
                    res.append(keep_case(part, w))
                new = '-'.join(res)
            elif i in self.adjs:
                a = self.adjs[i]
                gram = {CASES_R[case], number}
                if number == 'sing':
                    gram.add(self.gender)
                if case == 'accs' and (number == 'plur' or self.gender == 'masc'):
                    gram.add(self.anim)
                w = inflect(a, gram) or tok
                new = keep_case(tok, w)
            out.append(text_slice(self.text, last, s))
            out.append(new)
            last = e
        out.append(self.text[last:])
        return ''.join(out)

    def word(self):
        forms = []
        for k in keys('сущ'):
            forms.append(self.form(CASES[k['CASE']], k['NUMBER'] == 'мн', k['NOUN_FORM'] == 'счт'))
        props = ['од' if self.anim == 'anim' else 'но', {'masc': 'мр', 'femn': 'жр', 'neut': 'ср'}.get(self.gender, 'мр')]
        if self.plural:
            props.append('мн')
        return ('сущ', props, forms)


CASES_R = {v: v for v in CASES.values()}


def text_slice(text, a, b):
    return text[a:b]


# ---------- dictionary words of the templates ----------
PREPOSITIONS = {
    'в': ['в', 'во', 'во'], 'с': ['с', 'со', 'со'], 'к': ['к', 'ко', 'ко'], 'о': ['о', 'об', 'обо'],
    'из': ['из', 'изо', 'изо'], 'под': ['под', 'подо', 'подо'], 'над': ['над', 'надо', 'надо'],
    'от': ['от', 'ото', 'ото'], 'без': ['без', 'безо', 'безо'], 'перед': ['перед', 'передо', 'передо'],
}


def verb_word(p):
    forms = []
    impf = 'impf' in p.tag
    for k in keys('гл'):
        vf = k['VERB_FORM']
        if vf == 'инф':
            g = {'INFN'}
        elif vf == 'пов':
            g = {'impr', 'sing' if k['NUMBER'] == 'ед' else 'plur'}
            if k.get('PERSON') == '1л':
                g.add('incl')
        else:
            t = k['TIME']
            num = 'sing' if k['NUMBER'] == 'ед' else 'plur'
            if t == 'прш':
                g = {'VERB', 'past', num}
                if num == 'sing':
                    g.add(GENDERS[k['GENDER']])
            else:
                person = {'1л': '1per', '2л': '2per', '3л': '3per'}[k['PERSON']]
                g = {'VERB', 'pres' if impf else 'futr', person, num}
                if t == 'буд' and impf:
                    inf = inflect(p, {'INFN'})
                    aux = {'1л': ('буду', 'будем'), '2л': ('будешь', 'будете'), '3л': ('будет', 'будут')}[k['PERSON']]
                    forms.append('%s %s' % (aux[0 if num == 'sing' else 1], inf))
                    continue
        f = inflect(p, g)
        if f is None and 'incl' in g:
            f = inflect(p, {'impr', 'plur'})
        forms.append(f or p.word)
    return ('гл', ['сов' if not impf else 'несов', 'взв' if p.normal_form.endswith(('ся', 'сь')) else 'прям'], forms)


def adjective_like(p, wtype):
    """прил / прич: full, short, comparative forms"""
    full, short = ('ADJF', 'ADJS') if wtype == 'прил' else ('PRTF', 'PRTS')
    base = [g for g in ('pres', 'past', 'actv', 'pssv') if g in p.tag] if wtype == 'прич' else []
    # get a full-form parse to inflect from
    src = p
    if short in p.tag:
        nf = M.parse(p.normal_form)
        src = next((x for x in nf if full in x.tag), p) if wtype == 'прил' else p
    forms = []
    form_key = 'ADJECTIVE_FORM' if wtype == 'прил' else 'PARTICIPLE_FORM'
    for k in keys(wtype):
        num = 'plur' if k.get('NUMBER') == 'мн' else 'sing'
        gender = GENDERS.get(k.get('GENDER', 'мр'), 'masc')
        if k[form_key] in ('крприл', 'крприч'):
            g = {short, num} | set(base)
            if num == 'sing':
                g.add(gender)
        elif k.get('GRADE') == 'сравн':
            g = {'COMP'}
        else:
            case = CASES[k['CASE']]
            g = {full, case, num} | set(base)
            if num == 'sing':
                g.add(gender)
            if case == 'accs' and (num == 'plur' or gender == 'masc'):
                g.add('anim' if k['ANIMALITY'] == 'од' else 'inan')
        f = inflect(src, g)
        if f is None and k.get('GRADE') == 'сравн':
            f = inflect(src, {full, 'nomn', 'sing', 'masc'})
        forms.append(f or p.word)
    props = ['кач'] if wtype == 'прил' else ['несов' if 'impf' in p.tag else 'сов']
    return (wtype, props, forms)


PERSONAL = {  # 3rd person: case -> (мр, ср, жр, мн)
    'им': ('он', 'оно', 'она', 'они'), 'рд': ('его', 'его', 'её', 'их'), 'дт': ('ему', 'ему', 'ей', 'им'),
    'вн': ('его', 'его', 'её', 'их'), 'тв': ('им', 'им', 'ей', 'ими'), 'пр': ('нём', 'нём', 'ней', 'них'),
}
AFTER_PREP = {'его': 'него', 'её': 'неё', 'их': 'них', 'ему': 'нему', 'ей': 'ней', 'им': 'ним', 'ими': 'ними'}


def personal_word(after_prep):
    forms = []
    for k in keys('мест'):
        row = PERSONAL[k['CASE']]
        f = row[3] if k['NUMBER'] == 'мн' else row[{'мр': 0, 'ср': 1, 'жр': 2}[k['GENDER']]]
        forms.append(AFTER_PREP.get(f, f) if after_prep else f)
    return ('мест', ['личн', '3л'], forms)


def pronoun_word(p):
    forms = []
    for k in keys('мест'):
        num = 'sing' if k['NUMBER'] == 'ед' else 'plur'
        g = {CASES[k['CASE']], num}
        if num == 'sing':
            g.add(GENDERS[k['GENDER']])
        f = inflect(p, g)
        if f and f.startswith('н') and not p.word.startswith('н'):
            # pymorphy may offer «него/ней» (after prepositions); the plain form is wanted
            alt = [x.word for x in p.lexeme if g <= x.tag.grammemes and not x.word.startswith('н')]
            f = alt[0] if alt else f
        forms.append(f or p.word)
    return ('мест', ['личн', '3л'], forms)


def noun_word(p):
    return Phrase(p.word).word()


# words whose part of speech pymorphy guesses differently than the templates mean
FORCE_POS = {'один': 'ADJF', 'был': 'VERB', 'его': 'NPRO', 'ним': 'NPRO', 'он': 'NPRO'}


def dictionary_word(w):
    if w in ('он', 'она', 'оно', 'они', 'его', 'её', 'ему', 'ей', 'им', 'ими', 'их'):
        return personal_word(False)
    if w in ('него', 'неё', 'нему', 'ней', 'ним', 'ними', 'них', 'нём'):
        return personal_word(True)
    if w in PREPOSITIONS:
        return ('предл', [], PREPOSITIONS[w])
    parses = M.parse(w)
    want = FORCE_POS.get(w)
    if want:
        parses = [p for p in parses if p.tag.POS == want] or parses
    order = ['VERB', 'INFN', 'PRTS', 'PRTF', 'ADJS', 'ADJF', 'NPRO', 'NOUN']
    parses = sorted(parses, key=lambda p: (0 if p.word == w else 1, order.index(p.tag.POS) if p.tag.POS in order else 99))
    p = parses[0]
    pos = p.tag.POS
    if pos in ('VERB', 'INFN'):
        return verb_word(p)
    if pos in ('ADJF', 'ADJS'):
        return adjective_like(p, 'прил')
    if pos in ('PRTF', 'PRTS'):
        return adjective_like(p, 'прич')
    if pos == 'NPRO':
        return pronoun_word(p)
    if pos == 'NOUN':
        return noun_word(p)
    if pos == 'NUMR' and w == 'один':
        return adjective_like(p, 'прил')
    raise SystemExit('cannot classify template word %r (%s)' % (w, p.tag))


# ---------- sources ----------
def ts_const(path, name):
    s = open(os.path.join(ROOT, path), encoding='utf-8').read()
    m = re.search(r'export const ' + name + r'\b[^=]*= (.*?);\n', s, re.S)
    return json.loads(m.group(1))


EXTERNALS = set('hero mob companion actor killer artifact item old town coins exp level energy hp power value count price '
                'ability title book page rite habit option card slot mtype ctype race what honor peace '
                'initiator receiver antagonist initiator_position receiver_position antagonist_position'.split())
EXTRA_WORDS = ['незнакомец', 'город', 'эмиссар']  # defaults of missing quest actors, emissary titles


def template_words():
    s = open(os.path.join(ROOT, 'api/_lib/phrases.ts'), encoding='utf-8').read()
    s = s[s.index('export const PHRASES'):]
    q = open(os.path.join(ROOT, 'api/_lib/quest_texts.ts'), encoding='utf-8').read()
    s += q[q.index('export const'):q.index('export function fill')]
    out = set(EXTRA_WORDS)
    for var in re.findall(r'\[([^\]\["]+)\]', s):
        wid = var.split('|')[0].strip().lower()
        if wid not in EXTERNALS and re.fullmatch(r'[а-яё-]+', wid):
            out.add(wid)
    return sorted(out)


def names():
    out = []
    for m in ts_const('api/_lib/tale.ts', 'MOBS'):
        out.append(m[0])
        out.extend(m[3])
    out += [a[0] for a in ts_const('api/_lib/tale.ts', 'ARTIFACTS')]
    out += [c[0] for c in ts_const('api/_lib/tale.ts', 'COMPANIONS')]
    s = open(os.path.join(ROOT, 'api/_lib/world_data.ts'), encoding='utf-8').read()
    m = re.search(r'export const PLACES: PlaceDef\[\] = (.*?);\n', s, re.S)
    out += [p['name'] for p in json.loads(m.group(1))]
    seen, res = set(), []
    for n in out:
        if n not in seen:
            seen.add(n)
            res.append(n)
    return res


# ---------- output ----------
def encode(forms):
    """first form as is, the rest as <shared prefix length char><suffix>, joined by |"""
    out = [forms[0]]
    for f in forms[1:]:
        n = 0
        base = forms[0]
        while n < len(f) and n < len(base) and f[n] == base[n] and n < 60:
            n += 1
        out.append(chr(48 + n) + f[n:])
    return '|'.join(out)


def main():
    words = []
    review = []
    for w in sorted(set(template_words()) | set(PREPOSITIONS)):
        t, props, forms = dictionary_word(w)
        words.append((t, props, forms))
        review.append('%s [%s %s]: %s' % (w, t, ','.join(props), ' / '.join(forms)))
    review.append('')
    name_words = []
    beings = set(m[0] for m in ts_const('api/_lib/tale.ts', 'MOBS')) | set(c[0] for c in ts_const('api/_lib/tale.ts', 'COMPANIONS'))
    for n in names():
        t, props, forms = Phrase(n, animate=n in beings).word()
        name_words.append((t, props, forms))
        k = keys('сущ')
        pick = lambda case, num='ед': forms[next(i for i, x in enumerate(k) if x['NOUN_FORM'] == 'нс' and x['NUMBER'] == num and x['CASE'] == case)]
        review.append('%s [%s]: рд %s | вн %s | тв %s | пр %s' % (n, ','.join(props), pick('рд'), pick('вн'), pick('тв'), pick('пр')))

    lines = [
        '// AUTO-GENERATED by scripts/build_lexicon.py — do not edit by hand.',
        '// Forms of words for the utg templates (api/_lib/phrases.ts) and of game names. Morphology: pymorphy3 + OpenCorpora.',
        '// Each entry: [type, properties, forms] — forms in utg key order; after the first form: <prefix length as char 0+n><suffix>, joined by |.',
        '/* eslint-disable */',
        'export const VOCAB: [string, string, string][] = ' + json.dumps([[t, ','.join(p), encode(f)] for t, p, f in words], ensure_ascii=False) + ';',
        'export const NAMES: [string, string, string][] = ' + json.dumps([[t, ','.join(p), encode(f)] for t, p, f in name_words], ensure_ascii=False) + ';',
        '',
    ]
    open(os.path.join(ROOT, 'api/_lib/lexicon_data.ts'), 'w', encoding='utf-8').write('\n'.join(lines))
    os.makedirs(os.path.join(ROOT, 'data'), exist_ok=True)
    open(os.path.join(ROOT, 'data/lexicon-review.txt'), 'w', encoding='utf-8').write('\n'.join(review) + '\n')
    print('vocab %d, names %d' % (len(words), len(name_words)), file=sys.stderr)


if __name__ == '__main__':
    main()
