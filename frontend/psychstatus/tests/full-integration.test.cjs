'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { setup } = require('./helpers/scale-dom.cjs');
function appWithStore() {
    const app = setup({ full: true });
    const state = { caseId: 'full-case', scales: { assessments: {}, history: [] } };
    app.context.PsyCase = { get: () => state, save() {} };
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/js/scales/storage-adapter.js'), 'utf8'), app.context);
    return { ...app, state };
}
function negative(S) {
    const a = S.createAssessment('cssrs', 'full-case');
    ['q1', 'q2', 'behavior_actual', 'behavior_nssi', 'behavior_interrupted', 'behavior_aborted', 'behavior_preparatory', 'behavior_summary'].forEach(id => { a.answers[id] = false; });
    return a;
}
function positive(S) {
    const a = negative(S);
    ['q1', 'q2', 'q3', 'q4', 'q5'].forEach(id => { a.answers[id] = true; });
    a.answers.intensity_type = 5;
    ['frequency', 'duration', 'control', 'deterrents', 'reasons'].forEach(id => { a.answers['intensity_' + id] = 5; });
    return a;
}

function openCriteria(filled = false) {
    const app = appWithStore();
    if (filled) {
        const a = app.S.store.get('spi-a');
        Object.keys(a.answers).forEach(id => { a.answers[id] = 0; });
        a.details.basicSymptomPeriodConfirmed = true;
    }
    const panel = app.document.createElement('div'); panel.id = 'scales-panel';
    const tabs = app.document.createElement('div'); tabs.id = 'scales-tabs';
    app.document.body.append(panel, tabs); app.S.init();
    tabs.children.find(tab => tab.dataset.scale === 'spi-a').click();
    return { ...app, panel };
}

test('JSON export names use the assessment date and the local time of its saved edit', () => {
    const { S, document, panel } = openCriteria();
    const assessment = S.store.get('spi-a');
    assessment.date = '2026-11-24';
    assessment.updatedAt = new Date(2026, 10, 27, 9, 5, 3).toISOString();
    const download = panel.querySelectorAll('button').find(button => button.textContent === 'Экспорт JSON');
    download.click();
    download.click();
    assert.deepEqual(document.downloads.map(file => file.name), Array(2).fill('PSYDRAFT-SPI-A-2026-11-24_09-05-03.json'));
    assessment.updatedAt = '';
    download.click();
    assert.equal(document.downloads[2].name, 'PSYDRAFT-SPI-A-2026-11-24.json');
});

test('SPI-A completeness hints sit beside their fields while the summary links focus the exact missing answers', () => {
    const { S, document, panel } = openCriteria();
    const links = () => panel.querySelector('#scales-error-summary').querySelectorAll('a');
    const comments = panel.querySelector('.scales-comments');
    const editIndex = comments.children.indexOf(comments.querySelector('.scales-report-edit'));
    const disclosure = panel.querySelector('#scales-error-summary');
    assert.equal(comments.children[editIndex + 1], disclosure);
    assert.equal(disclosure.tagName, 'DETAILS');
    assert.ok(!disclosure.open);
    assert.equal(disclosure.querySelector('summary').textContent, 'Нужно заполнить или уточнить: 29');
    disclosure.open = true;
    assert.equal(links().length, 29);
    assert.equal(panel.querySelector('#scales-results').querySelectorAll('.scales-warning').length, 0);
    const frequency = document.getElementById('scales-answer-spi-a-B1');
    assert.equal(frequency.getAttribute('aria-invalid'), 'true');
    const hint = document.getElementById(frequency.getAttribute('aria-describedby'));
    assert.equal(hint.parentNode, frequency.parentNode);
    assert.match(hint.textContent, /Не оценён феномен B1/);
    const dotted = document.getElementById('scales-answer-spi-a-O4.1');
    let scrolled;
    dotted.scrollIntoView = options => { scrolled = options; };
    links().find(link => link.href === '#' + dotted.id).click();
    assert.equal(document.activeElement, dotted);
    assert.equal(scrolled.block, 'center');

    const period = document.getElementById('scales-basic-period-confirmation');
    assert.equal(period.getAttribute('aria-invalid'), 'true');
    period.checked = true; period.dispatch('change');
    assert.equal(period.getAttribute('aria-invalid'), null);
    assert.equal(links().length, 28);
    assert.equal(panel.querySelector('#scales-error-summary').open, true);
    assert.equal(disclosure.querySelector('summary').textContent, 'Нужно заполнить или уточнить: 28');
    for (const code of [8, 9]) {
        frequency.value = String(code); frequency.dispatch('change');
        assert.match(document.getElementById(frequency.getAttribute('aria-describedby')).textContent, new RegExp('код ' + code));
        assert.equal(panel.querySelector('#scales-results').querySelectorAll('.scales-warning').length, 0);
    }
    const date = document.getElementById('scales-date-spi-a');
    date.value = ''; date.dispatch('input');
    assert.ok(links().some(link => link.href === '#' + date.id));
    assert.match(document.getElementById(date.getAttribute('aria-describedby')).textContent, /корректную дату/);
    date.value = S.localDate(); date.dispatch('input');
    assert.equal(date.getAttribute('aria-invalid'), null);

    S.getDefinition('spi-a').items.forEach(item => {
        const control = document.getElementById('scales-answer-spi-a-' + item.id);
        control.value = '0'; control.dispatch('change');
    });
    assert.equal(S.evaluate(S.store.get('spi-a')).complete, true);
    assert.equal(panel.querySelector('#scales-error-summary'), null);
    assert.equal(panel.querySelectorAll('.scales-field-error').length, 0);
});

test('SPI-A conditional confirmation and onset hints follow revealed controls and retain clinical warnings separately', () => {
    const { S, document, panel } = openCriteria(true);
    const frequency = document.getElementById('scales-answer-spi-a-C2');
    frequency.value = '3'; frequency.dispatch('change');
    let clinical = document.getElementById('scales-basic-C2-clinicallyConfirmed');
    assert.equal(clinical.getAttribute('aria-invalid'), 'true');
    assert.match(document.getElementById(clinical.getAttribute('aria-describedby')).textContent, /клиническое подтверждение/);
    assert.equal(document.getElementById('scales-basic-C2-onset12Months'), null);
    panel.querySelector('#scales-error-summary').querySelector('a').click();
    assert.equal(document.activeElement, clinical);
    clinical.value = 'true'; clinical.dispatch('change');
    clinical = document.getElementById('scales-basic-C2-clinicallyConfirmed');
    assert.equal(clinical.getAttribute('aria-invalid'), null);
    let onset = document.getElementById('scales-basic-C2-onset12Months');
    assert.equal(onset.getAttribute('aria-invalid'), 'true');
    assert.match(document.getElementById(onset.getAttribute('aria-describedby')).textContent, /12 месяцев/);
    assert.equal(panel.querySelector('#scales-error-summary').querySelector('a').href, '#' + onset.id);
    onset.value = 'true'; onset.dispatch('change');
    assert.equal(panel.querySelector('#scales-error-summary'), null);
    assert.equal(S.evaluate(S.store.get('spi-a')).coper.value, true);
    const warnings = panel.querySelector('#scales-results').querySelectorAll('.scales-warning');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0].textContent, /Критериальные признаки/);
    onset = document.getElementById('scales-basic-C2-onset12Months');
    onset.value = ''; onset.dispatch('change');
    assert.ok(panel.querySelector('#scales-error-summary'));
    frequency.value = '0'; frequency.dispatch('change');
    assert.equal(document.getElementById('scales-basic-C2-clinicallyConfirmed'), null);
    assert.equal(document.getElementById('scales-basic-C2-onset12Months'), null);
    assert.equal(panel.querySelector('#scales-error-summary'), null);
    assert.equal(panel.querySelectorAll('.scales-field-error').length, 0);
    assert.equal(S.evaluate(S.store.get('spi-a')).complete, true);
});
test('full definitions activate together and preserve numeric domain arithmetic and editable SOPS period', () => {
    const { S } = setup({ full: true });
    for (const id of ['sops', 'bnss', 'cdss']) {
        const a = S.createAssessment(id, 'full-case');
        S.getDefinition(id).items.forEach(item => { a.answers[item.id] = item.max; });
        assert.equal(S.getDefinition(id).mode, 'interview');
        if (id === 'sops') { assert.equal(S.evaluate(a).complete, false); a.period = 'Последний месяц'; }
        const r = S.evaluate(a); assert.equal(r.complete, true); assert.equal(r.total, { sops: 114, bnss: 78, cdss: 27 }[id]);
        assert.ok(S.getDefinition(id).items.every(item => item.anchors.length === item.max + 1));
    }
    const a = S.createAssessment('bnss', 'full-case');
    [2, 3, 1, 4, 2, 1, 3, 2, 1, 2, 3, 1, 3].forEach((value, index) => { a.answers['B' + (index + 1)] = value; });
    const r = S.evaluate(a); assert.equal(r.total, 28); assert.equal(r.domains.motivation.value, 14); assert.equal(r.domains.expression.value, 10);
});
test('missing or unknown saved instrument versions cannot be promoted to a completed full interview', () => {
    const { S } = setup({ full: true }); const a = S.createAssessment('bnss', 'full-case');
    Object.keys(a.answers).forEach(id => { a.answers[id] = 0; });
    assert.equal(S.evaluate(a).complete, true);
    a.scaleVersion = ''; assert.equal(S.evaluate(a).complete, false); assert.equal(S.getDefinition('bnss', a), null);
    a.scaleVersion = 'unknown'; assert.equal(S.evaluate(a).complete, false);
});
function openLegacyBnss(complete) {
    const app = appWithStore();
    const legacy = Object.values(app.S.versions.bnss).find(def => def.mode === 'scores');
    const assessment = app.S.createAssessment('bnss', 'full-case');
    Object.assign(assessment, { scaleVersion: legacy.version, translationVersion: legacy.translationVersion,
        source: legacy.source, period: legacy.period, clinicianComment: 'Комментарий прежней оценки' });
    legacy.items.forEach(item => { assessment.answers[item.id] = complete ? 2 : null; });
    if (!complete) assessment.answers.B1 = 0;
    app.state.scales.assessments.bnss = assessment;
    const panel = app.document.createElement('div'); panel.id = 'scales-panel';
    const tabs = app.document.createElement('div'); tabs.id = 'scales-tabs';
    app.document.body.append(panel, tabs); app.S.init();
    tabs.children.find(tab => tab.dataset.scale === 'bnss').click();
    return { ...app, assessment, legacy, panel };
}
test('saved completed legacy BNSS advertises the full edition before its old notice and upgrades to a separate blank assessment', () => {
    const { S, state, assessment, legacy, panel } = openLegacyBnss(true);
    assert.equal(S.evaluate(assessment).complete, true);
    const saved = JSON.parse(JSON.stringify(assessment));
    const upgrade = panel.querySelector('.scales-version-upgrade');
    assert.ok(upgrade, 'the full edition must be discoverable while a saved legacy assessment is open');
    assert.equal(panel.children.indexOf(upgrade), 1, 'the upgrade notice follows the scale title');
    assert.ok(upgrade.textContent.includes(S.getDefinition('bnss').version));
    const oldNotice = panel.children.find(node => node.textContent.endsWith(legacy.notice));
    const savedVersion = panel.children.find(node => node.textContent.startsWith('Сохранённая редакция: '));
    assert.ok(oldNotice); assert.ok(savedVersion);
    assert.ok(panel.children.indexOf(upgrade) < panel.children.indexOf(oldNotice));
    assert.ok(panel.children.indexOf(upgrade) < panel.children.indexOf(savedVersion));
    const start = upgrade.querySelector('button');
    assert.equal(start.textContent, 'Открыть полную BNSS — новая оценка');
    start.click();
    const current = state.scales.assessments.bnss;
    assert.notEqual(current.id, saved.id);
    assert.equal(current.scaleVersion, S.getDefinition('bnss').version);
    assert.equal(S.getDefinition('bnss', current).mode, 'interview');
    assert.ok(Object.values(current.answers).every(value => value === null));
    assert.equal(current.clinicianComment, '');
    const history = S.store.history('bnss');
    assert.equal(history.length, 1);
    assert.equal(history[0].id, saved.id);
    assert.equal(history[0].scaleVersion, legacy.version);
    assert.deepEqual(JSON.parse(JSON.stringify(history[0].answers)), saved.answers);
    assert.equal(history[0].clinicianComment, saved.clinicianComment);
    assert.equal(Object.isFrozen(history[0]), true);
    assert.equal(panel.querySelector('.scales-version-upgrade'), null);
});
test('canceling an upgrade leaves an incomplete legacy BNSS answer and comment untouched', () => {
    const { S, state, document, assessment, panel } = openLegacyBnss(false);
    assert.equal(S.evaluate(assessment).complete, false);
    const saved = JSON.stringify(assessment);
    panel.querySelector('.scales-version-upgrade').querySelector('button').click();
    const confirmation = document.querySelectorAll('.scales-confirmation')[0];
    assert.ok(confirmation, 'a legacy draft must not be replaced without confirmation');
    assert.equal(state.scales.assessments.bnss, assessment);
    assert.equal(JSON.stringify(assessment), saved);
    confirmation.querySelectorAll('button').find(button => button.textContent === 'Отмена').click();
    assert.equal(document.querySelectorAll('.scales-confirmation').length, 0);
    assert.equal(state.scales.assessments.bnss, assessment);
    assert.equal(JSON.stringify(assessment), saved);
    assert.equal(S.store.history('bnss').length, 0);
});
test('full C-SSRS keeps behavior independent of ideation and NSSI separate from attempts', () => {
    const { S } = setup({ full: true }); const a = negative(S);
    assert.equal(S.evaluate(S.createAssessment('cssrs', 'full-case')).intensityApplicable, null);
    assert.equal(S.validate(a).required, 8); assert.equal(S.evaluate(a).complete, true);
    assert.equal(S.evaluate(a).severity, 0); assert.equal(S.evaluate(a).intensityTotal, null); assert.equal(S.evaluate(a).total, null);
    a.answers.behavior_nssi = true;
    assert.equal(S.evaluate(a).complete, true); assert.equal(S.evaluate(a).behavior, false); assert.equal(S.evaluate(a).nssi, true);
    assert.match(S.resultText(a), /несуицидальные самоповреждения — да/);
    a.answers.behavior_summary = true;
    assert.equal(S.evaluate(a).complete, false); assert.equal(S.evaluate(a).behavior, null);
    a.answers.behavior_summary = null; assert.equal(S.evaluate(a).behavior, null);
});
test('full C-SSRS intensity requires the identified most severe idea and all five operands', () => {
    const { S } = setup({ full: true }); const a = positive(S);
    assert.equal(S.evaluate(a).complete, true); assert.equal(S.evaluate(a).severity, 5); assert.equal(S.evaluate(a).intensityTotal, 25);
    a.answers.intensity_type = 1;
    assert.equal(S.evaluate(a).complete, false); assert.equal(S.evaluate(a).intensityTotal, null); assert.equal(S.evaluate(a).severity, 5);
    a.answers.intensity_type = 5; a.answers.intensity_control = 0; a.answers.intensity_deterrents = 0; a.answers.intensity_reasons = 0;
    assert.equal(S.evaluate(a).intensityTotal, 10);
    a.answers.intensity_duration = null; assert.equal(S.evaluate(a).intensityTotal, null);
});
test('revealed full interview sections retain their source order and typed operands save on input', () => {
    const app = appWithStore();
    const panel = app.document.createElement('div'); panel.id = 'scales-panel';
    const tabs = app.document.createElement('div'); tabs.id = 'scales-tabs';
    app.document.body.append(panel, tabs); app.S.init();
    tabs.children.find(tab => tab.dataset.scale === 'cssrs').click();
    const q1 = app.document.getElementById('scales-answer-cssrs-q1'); q1.value = 'true'; q1.dispatch('change');
    const groups = panel.querySelector('#scales-items').children.map(node => node.dataset.group);
    assert.ok(groups.indexOf('intensity') < groups.indexOf('behavior'));
    const type = app.document.getElementById('scales-answer-cssrs-intensity_type'); type.value = '1'; type.dispatch('input');
    assert.equal(app.S.store.get('cssrs').answers.intensity_type, 1);
});
test('full C-SSRS requires actual-attempt quantities and actual/potential injury without inferring missing zeros', () => {
    const { S } = setup({ full: true }); const a = negative(S);
    a.answers.behavior_actual = true; a.answers.behavior_summary = true;
    assert.equal(S.evaluate(a).complete, false);
    a.answers.actual_count = 1;
    for (const prefix of ['latest', 'worst', 'first']) a.answers['lethality_' + prefix + '_actual'] = 0;
    assert.equal(S.evaluate(a).complete, false);
    for (const prefix of ['latest', 'worst', 'first']) a.answers['lethality_' + prefix + '_potential'] = 0;
    assert.equal(S.evaluate(a).complete, true); assert.equal(S.evaluate(a).behavior, true);
    a.answers.actual_count = 0; assert.equal(S.evaluate(a).complete, false);
    a.answers.actual_count = 1; a.answers.lethality_latest_date = '2099-01-01'; assert.equal(S.evaluate(a).complete, false);
});
test('full C-SSRS revision retains prior positive branches and historical evidence until explicit confirmation', () => {
    const { S, state } = appWithStore(); const a = positive(S); state.scales.assessments.cssrs = a;
    S.store.update('cssrs', current => { current.answers.q1 = false; current.answers.q2 = false; });
    assert.equal(S.evaluate(a).complete, false); assert.equal(S.evaluate(a).severity, null); assert.equal(S.evaluate(a).behavior, null);
    assert.equal(a.answers.q5, true);
    assert.equal(S.store.confirmRevision('cssrs'), true);
    assert.equal(S.evaluate(a).complete, true); assert.equal(S.evaluate(a).severity, 0);
    assert.equal(a.answerRevisionHistory[0].previousAnswers.q5, true);
    assert.equal(a.answers.intensity_frequency, null); assert.equal(Object.isFrozen(a.answerRevisionHistory[0]), true);
});
test('C-SSRS form changes create a separate version and never carry full answers into the screener', () => {
    const { S, state } = appWithStore(); state.scales.assessments.cssrs = positive(S);
    const firstId = state.scales.assessments.cssrs.id;
    const recent = S.store.setForm('cssrs', 'recent');
    assert.notEqual(recent.id, firstId); assert.equal(S.getDefinition('cssrs', recent).mode, 'cssrs');
    assert.equal(recent.answers.q1, null); assert.equal(S.store.history('cssrs').length, 1);
    const full = S.store.setForm('cssrs', 'kr-baseline'); assert.equal(S.getDefinition('cssrs', full).mode, 'cssrs-full');
    assert.equal(full.answers.behavior_actual, null); assert.equal(S.store.setForm('cssrs', 'followup'), false);
    full.form = 'damaged-form';
    assert.equal(S.store.newAssessment('cssrs').form, 'kr-baseline');
});
test('criteria completeness, Russian comparisons and print sheets retain independent COGDIS/COPER operands', () => {
    const { S } = setup({ full: true }); const a = S.createAssessment('spi-a', 'full-case');
    S.getDefinition('spi-a').items.forEach(item => { a.answers[item.id] = 0; });
    assert.equal(S.validate(a).complete, false); assert.equal(S.evaluate(a).complete, false);
    a.details.basicSymptomPeriodConfirmed = true;
    assert.equal(S.validate(a).complete, true); assert.equal(S.evaluate(a).coper.value, false);
    const previous = JSON.parse(JSON.stringify(a)); previous.id = 'prior-criteria';
    a.answers.C2 = 3; a.details.basicSymptoms = { C2: { clinicallyConfirmed: true, onset12Months: true } };
    assert.equal(S.evaluate(a).complete, true); assert.equal(S.evaluate(a).coper.value, true);
    const comparison = S.compareAssessments(a, previous);
    assert.equal(comparison.rows[1].current, 'Критерии выполнены'); assert.equal(comparison.rows[1].delta, null);
    const html = S.printSheetHTML(a);
    assert.match(html, /не менее 12 месяцев назад: Да/); assert.match(html, /COPER/); assert.match(html, /не полное интервью/);
});
test('full print sheets preserve source questions, zero anchors, selected criteria and unsafe hidden evidence', () => {
    const { S } = setup({ full: true }); const a = positive(S);
    a.answers.q1 = false; a.answers.q2 = false;
    const sheet = S.buildPrintSheet(a).textContent;
    assert.match(sheet, /ранее положительный ответ/); assert.match(sheet, /реальная опасность/);
    assert.match(sheet, /Оценка не завершена/);
    const b = S.createAssessment('cdss', 'full-case'); b.answers.C1 = 0;
    assert.match(S.buildPrintSheet(b).textContent, /Критерий: Отсутствует/);
});
