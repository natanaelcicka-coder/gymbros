"""Ajuste de fórmulas para el maniquí 3D de "Mi progreso" a partir de ANSUR II (2012).

Uso:  python -I tools/body-model/ansur-fit.py <carpeta con los CSV de ANSUR II> <salida.json>
Requiere numpy. Unidades de salida: cm y kg (ANSUR viene en mm y en hectogramos).
Todas las regresiones son mínimos cuadrados ordinarios sobre logaritmos naturales:
    ln(y) = a + b1*ln(x1) + ...  =>  y = exp(a) * x1^b1 * ...   (x en cm o kg)
"""
import csv
import json
import os
import sys

import numpy as np

PCTS = [0.5, 2.5, 50, 97.5, 99.5]
FILES = {'male': 'ANSUR_II_MALE_Public.csv', 'female': 'ANSUR_II_FEMALE_Public.csv'}
# columnas en mm que se usan (se pasan a cm)
MM_COLS = [
    'stature', 'cervicaleheight', 'crotchheight', 'acromialheight', 'kneeheightmidpatella',
    'sittingheight', 'eyeheightsitting', 'suprasternaleheight', 'chestheight', 'waistheightomphalion', 'buttockheight',
    'acromionradialelength', 'radialestylionlength', 'handlength', 'footlength',
    'headcircumference', 'tragiontopofhead', 'mentonsellionlength',
    'biacromialbreadth', 'bideltoidbreadth',
    'neckcircumference', 'neckcircumferencebase', 'chestcircumference', 'shouldercircumference',
    'waistcircumference', 'bicepscircumferenceflexed',
    'buttockcircumference', 'thighcircumference', 'lowerthighcircumference', 'calfcircumference',
    'forearmcircumferenceflexed', 'wristcircumference', 'anklecircumference',
]
# rangos que aceptó el dueño (cm / kg); el brazo de la app es RELAJADO
OWNER = {'height': (135, 215), 'weight': (35, 250), 'neck': (26, 56), 'chest': (68, 165),
         'arm': (18, 58), 'waist': (50, 175), 'back': (80, 165)}
# atajo: flexionado − relajado sacado de medias de grupo (Petri et al. 2024, ISAK, población general de ~25 años:
# +2,5 cm en hombres y +0,9 en mujeres; futbolistas: +3,5 y +1,6). No es una diferencia pareada por persona:
# mejorarlo si aparece un estudio con la diferencia individual. Solo pesa en el antebrazo y en las reglas del brazo.
FLEX_MINUS_RELAXED = {'male': 2.5, 'female': 1.0}
# atajo: el sellion queda ~0–1,5 cm por encima del ángulo externo del ojo; se toma el medio. Solo mueve el largo
# absoluto del cuello (±0,75 cm), casi nada su escala con la altura (ver neck_front_sensitivity).
SELLION_ABOVE_EYE_CM = 0.75
# Recomendaciones para evaluar las fórmulas fuera de los datos (ver tools/body-model/README.md).
GUARDS = {
    'statureEvalCm': [145, 205],  # las PROPORCIONES (fracciones de la estatura) se evalúan con la estatura acotada acá
    'bmiEff': [15, 50],           # el peso efectivo se acota a este IMC con la estatura real
    'warnSd': 2.5,                # avisar "no coincide" pasado este desvío
    'clampSd': 3.5,               # para dibujar, acotar en este desvío
    'neckScale': [0.75, 1.3],     # atajo: la escala del largo del cuello se acota acá (fuera de 145–205 cm es extrapolación)
}
SWEEP_HEIGHTS = [120, 135, 145, 150, 160, 175, 190, 205, 215, 230]


def load(path):
    with open(path, newline='', encoding='latin-1') as fh:
        rows = list(csv.DictReader(fh))
    d = {k: np.array([float(r[k]) for r in rows]) / 10.0 for k in MM_COLS}
    d['weight'] = np.array([float(r['weightkg']) for r in rows]) / 10.0  # hectogramos -> kg
    self_kg = np.array([float(r['Weightlbs']) for r in rows]) * 0.45359237
    ok = self_kg > 0
    ratio = np.median(d['weight'][ok] / self_kg[ok])
    assert 0.98 < ratio < 1.02, f'el peso no está en hectogramos (mediana medido/declarado = {ratio})'
    # derivados
    d['head_neck'] = d['stature'] - d['cervicaleheight']
    d['trunk'] = d['cervicaleheight'] - d['crotchheight']
    d['leg'] = d['crotchheight']
    d['vertex_suprasternale'] = d['stature'] - d['suprasternaleheight']
    d['arm_to_wrist'] = d['acromionradialelength'] + d['radialestylionlength']
    d['arm_total'] = d['arm_to_wrist'] + d['handlength']
    d['bmi'] = d['weight'] / (d['stature'] / 100) ** 2
    assert np.allclose(d['head_neck'] + d['trunk'] + d['leg'], d['stature'])
    # Alto de la cabeza (vértex → mentón), que ANSUR no mide: trago→vértex + mentón→sellion − (desnivel trago→sellion).
    # El desnivel trago→ojo sale de las medidas sentado (mediana, no por persona: esa resta es ruidosa).
    eye_above_tragion = float(np.median(d['tragiontopofhead'] - (d['sittingheight'] - d['eyeheightsitting'])))
    d['head_height'] = d['tragiontopofhead'] + d['mentonsellionlength'] - eye_above_tragion - SELLION_ABOVE_EYE_CM
    d['neck_front'] = d['vertex_suprasternale'] - d['head_height']  # del mentón a la horquilla del esternón
    assert d['neck_front'].min() > 0
    d['shoulder_gap'] = d['bideltoidbreadth'] - d['biacromialbreadth']
    assert d['shoulder_gap'].min() > 0
    return d, float(ratio), eye_above_tragion


def ols(y, xs):
    """ln(y) ~ a + sum b_i ln(x_i). Devuelve coeficientes y diagnóstico."""
    Y = np.log(y)
    X = np.column_stack([np.ones_like(Y)] + [np.log(x) for x in xs.values()])
    beta, *_ = np.linalg.lstsq(X, Y, rcond=None)
    res = Y - X @ beta
    n, p = X.shape
    sd = float(np.sqrt(res @ res / (n - p)))
    r2 = float(1 - res.var() / Y.var())
    assert 0 <= r2 <= 1
    cov = sd ** 2 * np.linalg.inv(X.T @ X)
    return {
        'formula': f"ln(y) = a + {' + '.join('b_' + k + '*ln(' + k + ')' for k in xs)}",
        'a': float(beta[0]),
        'b': {k: float(v) for k, v in zip(xs, beta[1:])},
        'se_b': {k: float(np.sqrt(cov[i + 1, i + 1])) for i, k in enumerate(xs)},
        'r2': r2,
        'sd_log': sd,
        'band_2_5sd': [float(np.exp(-2.5 * sd)), float(np.exp(2.5 * sd))],
        'resid_log_pcts': dict(zip(map(str, PCTS), map(float, np.percentile(res, PCTS)))),
        'n': int(n),
    }


def predict(m, **x):
    return float(np.exp(m['a'] + sum(m['b'][k] * np.log(x[k]) for k in m['b'])))


def pcts(v):
    return dict(zip(map(str, PCTS), map(float, np.percentile(v, PCTS))))


def clamp(v, lo, hi):
    return min(max(v, lo), hi)


def neck_scale_table(vs, hh, h_med):
    """Largo del cuello de adelante = (vértex→suprasternale) − (alto de cabeza), y su escala contra la mediana."""
    ref = predict(vs, stature=h_med) - predict(hh, stature=h_med)
    rows = []
    for h in SWEEP_HEIGHTS + [round(h_med, 1)]:
        n = predict(vs, stature=h) - predict(hh, stature=h)
        rows.append({'stature': h, 'neck_front_cm': n, 'scale': n / ref,
                     'scale_clamped': clamp(n / ref, *GUARDS['neckScale'])})
    return sorted(rows, key=lambda r: r['stature'])


def fit_sex(d, sex):
    H, W = d['stature'], d['weight']
    h_med = float(np.median(H))
    out = {'n': int(H.size), 'median_stature': h_med, 'median_weight': float(np.median(W))}

    # 1) proporciones por altura
    segs = ['head_neck', 'trunk', 'leg', 'kneeheightmidpatella', 'sittingheight', 'acromialheight',
            'vertex_suprasternale', 'head_height', 'neck_front', 'chestheight', 'waistheightomphalion', 'buttockheight',
            'acromionradialelength', 'radialestylionlength', 'arm_to_wrist', 'arm_total', 'handlength',
            'footlength', 'headcircumference', 'tragiontopofhead', 'mentonsellionlength',
            'biacromialbreadth', 'bideltoidbreadth']
    el = {}
    for s in segs:
        m = ols(d[s], {'stature': H})
        m['median'] = float(np.median(d[s]))
        m['median_fraction_of_stature'] = float(np.median(d[s] / H))
        el[s] = m
    # la suma de las tres partes predichas tiene que dar la estatura (sin smearing, como se usa en el maniquí)
    check = []
    for h in SWEEP_HEIGHTS:
        parts = {s: predict(el[s], stature=h) for s in ('head_neck', 'trunk', 'leg')}
        tot = sum(parts.values())
        check.append({'stature': h, **{s: round(v, 2) for s, v in parts.items()},
                      'sum': round(tot, 2), 'error_cm': round(tot - h, 3), 'error_pct': round(100 * (tot - h) / h, 3)})
    in_owner = [abs(c['error_pct']) for c in check if 135 <= c['stature'] <= 215]
    wsum = sum(float(np.mean(d[s] / H)) * el[s]['b']['stature'] for s in ('head_neck', 'trunk', 'leg'))
    # sensibilidad de la escala del cuello al desnivel sellion–ojo supuesto (0 a 1,5 cm)
    sens = {}
    for delta in (0.0, 1.5):
        hh = ols(d['head_height'] + SELLION_ABOVE_EYE_CM - delta, {'stature': H})
        tab = neck_scale_table(el['vertex_suprasternale'], hh, h_med)
        sens[str(delta)] = {r['stature']: round(r['scale'], 3) for r in tab if r['stature'] in (135, 145, 205, 215)}
    out['proportions'] = {'models': el, 'weighted_elasticity_sum': wsum, 'sum_check': check,
                          'sum_check_max_abs_pct_135_215': max(in_owner),
                          'sum_check_max_abs_pct_120_230': max(abs(c['error_pct']) for c in check),
                          'neck_front_table': neck_scale_table(el['vertex_suprasternale'], el['head_height'], h_med),
                          'neck_front_sensitivity_sellion_above_eye_cm': sens,
                          'neck_front_linear_cm': dict(zip(('a', 'b_stature'), map(float, np.polyfit(H, d['neck_front'], 1)[::-1])))}

    # 2) peso coherente con las medidas
    meas = {'stature': H, 'chest': d['chestcircumference'], 'waist': d['waistcircumference'],
            'neck': d['neckcircumference'], 'biceps_flexed': d['bicepscircumferenceflexed'],
            'shoulder': d['shouldercircumference']}
    no_bic = {k: v for k, v in meas.items() if k != 'biceps_flexed'}
    wm = {
        'full6': ols(W, meas),
        'no_biceps5': ols(W, no_bic),
        'h_chest_waist3': ols(W, {k: meas[k] for k in ('stature', 'chest', 'waist')}),
        'stature_only': ols(W, {'stature': H}),
    }
    # heterocedasticidad: desvío del residuo por quintil de IMC (modelo no_biceps5)
    m5 = wm['no_biceps5']
    res5 = np.log(W) - np.log([predict(m5, **{k: meas[k][i] for k in m5['b']}) for i in range(H.size)])
    q = np.percentile(d['bmi'], [20, 40, 60, 80])
    bins = np.digitize(d['bmi'], q)
    wm['no_biceps5']['resid_sd_by_bmi_quintile'] = [float(res5[bins == i].std()) for i in range(5)]
    wm['no_biceps5']['bmi_quintile_cuts'] = [float(x) for x in q]
    out['weight_models'] = wm
    out['weight_sd_civil'] = max(wm['no_biceps5']['resid_sd_by_bmi_quintile'])

    # 3) partes que no se miden
    targets = {'buttock': 'buttockcircumference', 'thigh': 'thighcircumference',
               'lower_thigh': 'lowerthighcircumference', 'calf': 'calfcircumference',
               'forearm_flexed': 'forearmcircumferenceflexed', 'wrist': 'wristcircumference',
               'ankle': 'anklecircumference'}
    full = {'stature': H, 'weight': W, **{k: v for k, v in meas.items() if k != 'stature'}}
    nob = {k: v for k, v in full.items() if k != 'biceps_flexed'}
    um = {}
    for name, col in targets.items():
        mf, mn, ms = ols(d[col], full), ols(d[col], nob), ols(d[col], {'stature': H, 'weight': W})
        gain = 100 * (1 - mf['sd_log'] / mn['sd_log'])
        rec = 'full' if gain > 5 else 'no_biceps'  # el bíceps solo entra donde baja el desvío más de 5 %
        um[name] = {'median': float(np.median(d[col])), 'full': mf, 'no_biceps': mn, 'simple_h_w': ms,
                    'biceps_sd_gain_pct': gain, 'recommended': rec,
                    'sd_reduction_vs_simple_pct': 100 * (1 - um_sd(mf, mn, rec) / ms['sd_log'])}
    out['unmeasured'] = um

    # 4) relaciones entre medidas
    C, BMI, S = d['chestcircumference'], d['bmi'], d['shouldercircumference']
    ratios = {'shoulder/chest': S / C, 'neck/chest': d['neckcircumference'] / C,
              'biceps_flexed/chest': d['bicepscircumferenceflexed'] / C,
              'arm_relaxed_est/chest': (d['bicepscircumferenceflexed'] - FLEX_MINUS_RELAXED[sex]) / C,
              'waist/chest': d['waistcircumference'] / C,
              'waist/stature': d['waistcircumference'] / H, 'bmi': BMI,
              'shoulder/stature': S / H}
    all6 = {'stature': H, 'weight': W, 'chest': C, 'waist': d['waistcircumference'],
            'neck': d['neckcircumference'], 'shoulder': S}
    cond = {
        'shoulder~chest+stature': ols(S, {'chest': C, 'stature': H}),
        'chest~shoulder+stature': ols(C, {'shoulder': S, 'stature': H}),
        'neck~chest+bmi': ols(d['neckcircumference'], {'chest': C, 'bmi': BMI}),
        'biceps_flexed~chest+bmi': ols(d['bicepscircumferenceflexed'], {'chest': C, 'bmi': BMI}),
        'waist~chest+bmi': ols(d['waistcircumference'], {'chest': C, 'bmi': BMI}),
        'neck~bmi': ols(d['neckcircumference'], {'bmi': BMI}),
        # cabeza y anchos de hombro con TODAS las entradas del maniquí: son las elasticidades parciales que valen
        # cuando el socio cambia una sola medida y deja las demás (incluido el peso) quietas.
        'headcirc~all6': ols(d['headcircumference'], all6),
        'bideltoid~all6': ols(d['bideltoidbreadth'], all6),
        'biacromial~all6': ols(d['biacromialbreadth'], all6),
        # versiones parciales, solo para comparar: cambian según qué quede fijo
        'bideltoid~shoulder+chest': ols(d['bideltoidbreadth'], {'shoulder': S, 'chest': C}),
        'biacromial~shoulder+chest': ols(d['biacromialbreadth'], {'shoulder': S, 'chest': C}),
        'bideltoid~shoulder+stature': ols(d['bideltoidbreadth'], {'shoulder': S, 'stature': H}),
        'biacromial~shoulder+stature': ols(d['biacromialbreadth'], {'shoulder': S, 'stature': H}),
        'headcirc~stature+neck': ols(d['headcircumference'], {'stature': H, 'neck': d['neckcircumference']}),
        'headcirc~stature+weight': ols(d['headcircumference'], {'stature': H, 'weight': W}),
    }
    exp_hw = {k: ols(d[col], {'stature': H, 'weight': W}) for k, col in
              (('neck', 'neckcircumference'), ('chest', 'chestcircumference'), ('biceps_flexed', 'bicepscircumferenceflexed'),
               ('waist', 'waistcircumference'), ('shoulder', 'shouldercircumference'))}
    out['relations'] = {'ratio_pcts': {k: pcts(v) for k, v in ratios.items()},
                        'conditional': cond, 'expected_from_height_weight': exp_hw,
                        'shoulder_gap_bideltoid_minus_biacromial_cm': pcts(d['shoulder_gap'])}

    # 5) rangos
    relaxed = d['bicepscircumferenceflexed'] - FLEX_MINUS_RELAXED[sex]
    app = {'height': H, 'weight': W, 'neck': d['neckcircumference'], 'chest': C,
           'arm': relaxed, 'waist': d['waistcircumference'], 'back': S}
    rng = {}
    for k, v in app.items():
        lo, hi = OWNER[k]
        rng[k] = {'min': float(v.min()), 'p0.5': float(np.percentile(v, 0.5)), 'p50': float(np.median(v)),
                  'p99.5': float(np.percentile(v, 99.5)), 'max': float(v.max()),
                  'owner_range': [lo, hi], 'n_below': int((v < lo).sum()), 'n_above': int((v > hi).sum())}
    rng['arm']['note'] = f'estimado: bíceps flexionado − {FLEX_MINUS_RELAXED[sex]} cm'
    rng['biceps_flexed_raw'] = {'min': float(d['bicepscircumferenceflexed'].min()),
                                **{('p' + str(p)): float(np.percentile(d['bicepscircumferenceflexed'], p)) for p in (0.5, 50, 99.5)},
                                'max': float(d['bicepscircumferenceflexed'].max())}
    rng['bmi'] = {'min': float(BMI.min()), 'p0.5': float(np.percentile(BMI, 0.5)), 'p50': float(np.median(BMI)),
                  'p99.5': float(np.percentile(BMI, 99.5)), 'max': float(BMI.max())}
    out['ranges'] = rng
    return out


def um_sd(mf, mn, rec):
    return (mf if rec == 'full' else mn)['sd_log']


def pipeline(r, sex, c):
    """El recorrido recomendado para el maniquí, con las guardas. c: medidas de la app (brazo RELAJADO)."""
    H = c['height']
    Hc = clamp(H, *GUARDS['statureEvalCm'])
    x5 = dict(stature=H, chest=c['chest'], waist=c['waist'], neck=c['neck'], shoulder=c['back'])
    wpred = predict(r['weight_models']['no_biceps5'], **x5)
    sd = r['weight_sd_civil']
    ratio = c['weight'] / wpred
    weff = wpred * clamp(ratio, np.exp(-GUARDS['clampSd'] * sd), np.exp(GUARDS['clampSd'] * sd))
    lo, hi = (b * (H / 100) ** 2 for b in GUARDS['bmiEff'])
    weff = clamp(weff, lo, hi)
    x = dict(x5, weight=weff, biceps_flexed=c['arm'] + FLEX_MINUS_RELAXED[sex])
    out = {'input': c, 'stature_eval': Hc, 'weight_pred': wpred, 'c': ratio,
           'warn_weight': abs(np.log(ratio)) > GUARDS['warnSd'] * sd, 'weight_eff': weff, 'bmi_eff': weff / (H / 100) ** 2}
    for t, m in r['unmeasured'].items():
        z = predict(m[m['recommended']], **x)
        s = predict(m['simple_h_w'], stature=H, weight=weff)
        band = np.exp(2.5 * m['simple_h_w']['sd_log'])
        out[t] = clamp(z, s / band, s * band)
    cond = r['relations']['conditional']
    for k in ('headcirc', 'bideltoid', 'biacromial'):
        out[k] = predict(cond[k + '~all6'], **x)
    vs, hh = r['proportions']['models']['vertex_suprasternale'], r['proportions']['models']['head_height']
    neck = lambda h: predict(vs, stature=h) - predict(hh, stature=h)
    # fuera de statureEvalCm el maniquí es el de la estatura acotada escalado parejo: largo = H · fracción(Hc)
    out['neck_scale'] = clamp(H / Hc * neck(Hc) / neck(r['median_stature']), *GUARDS['neckScale'])
    return out


def examples(res):
    """Predicciones de control con los BODY_DEFAULTS de la app, cuerpos extremos y uno imposible."""
    cases = {
        'male': {'defaults': dict(height=175, weight=78, neck=38, chest=100, arm=33, waist=88, back=118),
                 'obeso_civil': dict(height=175, weight=140, neck=48, chest=135, arm=42, waist=140, back=140),
                 'musculoso': dict(height=180, weight=100, neck=43, chest=120, arm=42, waist=86, back=138),
                 'imposible_135': dict(height=135, weight=90, neck=56, chest=165, arm=40, waist=175, back=165)},
        'female': {'defaults': dict(height=162, weight=60, neck=32, chest=90, arm=27, waist=72, back=100),
                   'obesa_civil': dict(height=162, weight=110, neck=40, chest=125, arm=40, waist=120, back=125)},
    }
    out = {}
    for sex, cs in cases.items():
        r = res[sex]
        out[sex] = {}
        for name, c in cs.items():
            fx = c['arm'] + FLEX_MINUS_RELAXED[sex]
            x6 = dict(stature=c['height'], chest=c['chest'], waist=c['waist'], neck=c['neck'],
                      biceps_flexed=fx, shoulder=c['back'])
            wm = r['weight_models']
            e = {'input': c, 'weight_pred_full6': predict(wm['full6'], **x6),
                 'weight_pred_no_biceps5': predict(wm['no_biceps5'], **x6),
                 'weight_pred_h_chest_waist3': predict(wm['h_chest_waist3'], **x6)}
            full_x = dict(x6, weight=c['weight'])
            for t, m in r['unmeasured'].items():
                for k in ('full', 'no_biceps'):
                    e[f'{t}_{k}'] = predict(m[k], **full_x)
                e[t + '_simple'] = predict(m['simple_h_w'], **full_x)
            for k in ('headcirc', 'bideltoid', 'biacromial'):
                e[k + '_all6'] = predict(r['relations']['conditional'][k + '~all6'], **full_x)
            e['pipeline'] = pipeline(r, sex, c)
            out[sex][name] = e
        # barrido de la espalda con lo demás en los valores por defecto: el hueso no puede pasar al deltoides
        base = cs['defaults']
        out[sex]['back_sweep'] = []
        for back in (80, 100, 118, 140, 165):
            x = dict(stature=base['height'], weight=base['weight'], chest=base['chest'], waist=base['waist'],
                     neck=base['neck'], shoulder=back)
            a = predict(r['relations']['conditional']['biacromial~all6'], **x)
            dl = predict(r['relations']['conditional']['bideltoid~all6'], **x)
            out[sex]['back_sweep'].append({'back': back, 'biacromial': a, 'bideltoid': dl, 'gap': dl - a})
    return out


def range_extrapolation(res):
    """Medidas esperadas (mediana y ±2,5 DE) para cuerpos civiles extremos, contra los rangos del dueño.
    Extrapola fuera de ANSUR (población militar): es orientativo."""
    profiles = {'male': [(150, 16), (175, 16), (175, 50), (175, 60), (200, 40), (205, 22)],
                'female': [(140, 16), (150, 16), (162, 50), (162, 60), (185, 35)]}
    out = {}
    for sex, ps in profiles.items():
        hw = res[sex]['relations']['expected_from_height_weight']
        out[sex] = []
        for h, bmi in ps:
            w = bmi * (h / 100) ** 2
            row = {'height': h, 'bmi': bmi, 'weight': round(w, 1), 'outside_owner_range': []}
            for k, app in (('neck', 'neck'), ('chest', 'chest'), ('biceps_flexed', 'arm'), ('waist', 'waist'), ('shoulder', 'back')):
                m = hw[k]
                med = predict(m, stature=h, weight=w) - (FLEX_MINUS_RELAXED[sex] if k == 'biceps_flexed' else 0)
                lo, hi = med * m['band_2_5sd'][0], med * m['band_2_5sd'][1]
                row[app] = [round(lo, 1), round(med, 1), round(hi, 1)]
                olo, ohi = OWNER[app]
                if lo < olo or hi > ohi:
                    row['outside_owner_range'].append(app)
            if not OWNER['weight'][0] <= w <= OWNER['weight'][1]:
                row['outside_owner_range'].append('weight')
            out[sex].append(row)
    return out


def ts_constants(res):
    """Lo mínimo para el maniquí, como objeto TS: y = exp(a) * prod(x_i ^ b_i), x en cm/kg, sd en log."""
    def m(x):
        return {'a': x['a'], 'b': x['b'], 'sd': x['sd_log']}
    lengths = {'headNeck': 'head_neck', 'trunk': 'trunk', 'leg': 'leg', 'knee': 'kneeheightmidpatella',
               'sitting': 'sittingheight', 'acromialHeight': 'acromialheight', 'chestHeight': 'chestheight',
               'navelHeight': 'waistheightomphalion', 'buttockHeight': 'buttockheight',
               'vertexSuprasternale': 'vertex_suprasternale', 'headHeight': 'head_height', 'neckFront': 'neck_front',
               'upperArm': 'acromionradialelength', 'forearm': 'radialestylionlength', 'armToWrist': 'arm_to_wrist',
               'hand': 'handlength', 'foot': 'footlength', 'headCirc': 'headcircumference',
               'biacromial': 'biacromialbreadth', 'bideltoid': 'bideltoidbreadth'}
    dom_keys = {'height': 'stature', 'weight': 'weight', 'bmi': 'bmi', 'neck': 'neck', 'chest': 'chest',
                'arm': 'armRelaxedEst', 'waist': 'waist', 'back': 'back'}
    out = {'flexMinusRelaxedCm': FLEX_MINUS_RELAXED, 'guards': GUARDS}
    for sex in FILES:
        r = res[sex]
        out[sex] = {
            'medianStature': r['median_stature'], 'medianWeight': r['median_weight'],
            # dominio de los datos: fuera de [min, max] la fórmula extrapola
            'domain': {v: {q: r['ranges'][k][q] for q in ('min', 'p0.5', 'p99.5', 'max')} for k, v in dom_keys.items()},
            'lengthByStature': {k: m(r['proportions']['models'][v]) for k, v in lengths.items()},
            'weight': {k: m(v) for k, v in r['weight_models'].items() if k != 'stature_only'},
            'weightSdCivil': r['weight_sd_civil'],
            'unmeasured': {k: {'median': v['median'], 'recommended': 'full' if v['recommended'] == 'full' else 'noBiceps',
                               'full': m(v['full']), 'noBiceps': m(v['no_biceps']), 'simple': m(v['simple_h_w'])}
                           for k, v in r['unmeasured'].items()},
            'ratioPcts': r['relations']['ratio_pcts'],
            'shoulderGapPcts': r['relations']['shoulder_gap_bideltoid_minus_biacromial_cm'],
            'conditional': {k: m(v) for k, v in r['relations']['conditional'].items()},
            'expectedFromHeightWeight': {k: m(v) for k, v in r['relations']['expected_from_height_weight'].items()},
        }
    return ('// Generado por tools/body-model/ansur-fit.py a partir de ANSUR II (2012). No editar a mano.\n'
            '// y = exp(a) * x1^b1 * x2^b2 ...  (cm, kg, IMC); sd = desvío del residuo en log natural.\n'
            '// El bíceps de ANSUR es FLEXIONADO: biceps_flexed ≈ brazo relajado + flexMinusRelaxedCm.\n'
            '// domain: rango de los datos por sexo; fuera de él la fórmula extrapola. guards: cómo acotar (ver tools/body-model/README.md).\n'
            'export const ANSUR_FIT = ' + json.dumps(rounded(out, 5), ensure_ascii=False, indent=2) + ' as const;\n')


def rounded(o, nd=6):
    if isinstance(o, (bool, np.bool_)):
        return bool(o)
    if isinstance(o, float):
        return float(f'{o:.{nd}g}')
    if isinstance(o, dict):
        return {k: rounded(v, nd) for k, v in o.items()}
    if isinstance(o, list):
        return [rounded(v, nd) for v in o]
    return o


def main():
    data_dir, out_path = sys.argv[1], sys.argv[2]
    res = {'source': 'ANSUR II Public (Gordon et al. 2014), hombres 4082, mujeres 1986, sin filtrar',
           'units': 'cm, kg, IMC kg/m2; logaritmo natural; sd_log ~ desvío relativo (0,05 = 5 %)',
           'flex_minus_relaxed_cm_assumed': FLEX_MINUS_RELAXED, 'sellion_above_eye_cm_assumed': SELLION_ABOVE_EYE_CM,
           'guards': GUARDS}
    for sex, f in FILES.items():
        d, ratio, eye_above_tragion = load(os.path.join(data_dir, f))
        res[sex] = fit_sex(d, sex)
        res[sex]['weight_check_median_measured_over_selfreport'] = ratio
        res[sex]['eye_above_tragion_cm_median'] = eye_above_tragion
    res['examples'] = examples(res)
    res['range_extrapolation'] = range_extrapolation(res)
    with open(out_path, 'w', encoding='utf-8') as fh:
        json.dump(rounded(res), fh, ensure_ascii=False, indent=1)
    ts_path = os.path.join(os.path.dirname(os.path.abspath(out_path)), 'constantes.ts')
    with open(ts_path, 'w', encoding='utf-8') as fh:
        fh.write(ts_constants(res))
    print('ok', out_path, ts_path)


if __name__ == '__main__':
    main()
