#!/usr/bin/env python3
"""Builds hub/shared/kainynas/Kainynas_sablonas.xlsx — the one price-list template every app imports
(Pasiūlymai, Spintelių kūrėjas, Nesting, ShopFlow) through the same form (hub/shared/kainynas.js).

The reader finds the header row by its names, so the title rows above it may change; the column NAMES are
the contract (kainynas.js COLS). Rows whose Pastabos start with "PAVYZDYS" are examples and are skipped."""
import os
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.utils import get_column_letter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'hub/shared/kainynas/Kainynas_sablonas.xlsx')

INK, MUTED, ACC = '1D1D1F', '6E6E73', 'C46218'
HEAD_FILL = PatternFill('solid', fgColor='1F2A24')
REQ_FILL = PatternFill('solid', fgColor='2D3B33')
EX_FILL = PatternFill('solid', fgColor='F4F1EA')
BAND = PatternFill('solid', fgColor='FBF7F0')
thin = Side(style='thin', color='D9D6CF')
BOX = Border(left=thin, right=thin, top=thin, bottom=thin)

LISTS = {
    'tipas': ['Plokštė', 'Briauna', 'Stalviršis', 'Kita'],
    'paskirtis': ['Karkasas', 'Fasadas', 'Nugara', 'Stalčiai', 'Stalviršis', 'Kita'],
    'kryptis': ['Taip', 'Ne'],
    'vnt_mat': ['m²', 'lakštas', 'm', 'vnt'],
    'grupe': ['Lankstai', 'Stalčių sistemos', 'Bėgeliai', 'Pakėlimo mechanizmai', 'Kojos', 'Rankenos', 'Tvirtinimas', 'Apšvietimas', 'Kita'],
    'vnt_hw': ['vnt', 'kompl.', 'm', 'pora'],
}

# (header, width, required, list, number format, note)
MAT_COLS = [
    ('Kodas', 14, False, None, '@', 'Tiekėjo / jūsų kodas (SKU). Jei yra — eilutė atpažįstama pagal jį.'),
    ('Pavadinimas', 30, True, None, '@', 'Taip, kaip vadinate programose (pvz. „960 ST7“, „0,8mm ABS“).'),
    ('Tipas', 12, True, 'tipas', '@', 'Plokštė / Briauna / Stalviršis / Kita'),
    ('Paskirtis', 13, False, 'paskirtis', '@', 'Plokštei: kur naudojama (Pasiūlymuose — kategorija).'),
    ('Storis, mm', 10, False, None, '0.0', 'Plokštės ar briaunos storis.'),
    ('Ilgis, mm', 10, False, None, '0', 'Lakšto ilgis (plokštėms). Briaunai — nepildyti.'),
    ('Plotis, mm', 10, False, None, '0', 'Lakšto plotis; briaunai — juostos plotis.'),
    ('Tekstūros kryptis', 11, False, 'kryptis', '@', 'Taip — detalių sukti negalima (Nesting, Spintelių kūrėjas).'),
    ('Mato vnt.', 10, True, 'vnt_mat', '@', 'm² / lakštas / m / vnt — už ką nurodyta kaina.'),
    ('Kaina be PVM, €', 13, True, None, '#,##0.00', 'Kaina už mato vienetą, be PVM.'),
    ('Nuolaida, %', 10, False, None, '0.0', 'Jūsų nuolaida nuo kainos (jei yra).'),
    ('Tiekėjas', 16, False, None, '@', ''),
    ('Gamintojas', 14, False, None, '@', 'pvz. Egger, Kronospan, Rehau'),
    ('Pastabos', 24, False, None, '@', 'Eilutės, prasidedančios „PAVYZDYS“, neimportuojamos.'),
]
HW_COLS = [
    ('Kodas', 16, False, None, '@', 'Tiekėjo / jūsų kodas (SKU).'),
    ('Pavadinimas', 34, True, None, '@', 'Taip, kaip vadinate programose (pvz. „BLUM LANKSTAI“).'),
    ('Grupė', 18, True, 'grupe', '@', 'Furnitūros grupė.'),
    ('Mato vnt.', 10, True, 'vnt_hw', '@', 'vnt / kompl. / m / pora'),
    ('Kaina be PVM, €', 13, True, None, '#,##0.00', 'Kaina už mato vienetą, be PVM.'),
    ('Nuolaida, %', 10, False, None, '0.0', ''),
    ('Tiekėjas', 16, False, None, '@', ''),
    ('Gamintojas', 14, False, None, '@', 'pvz. Blum, Hettich, GTV'),
    ('Pastabos', 26, False, None, '@', 'Eilutės, prasidedančios „PAVYZDYS“, neimportuojamos.'),
]
MAT_EX = [
    ['EG-H1145-18', 'H1145 ST10 Bardolino ąžuolas', 'Plokštė', 'Fasadas', 18, 2800, 2070, 'Taip', 'lakštas', 74.5, 5, 'Tiekėjas UAB', 'Egger', 'PAVYZDYS — ištrinkite'],
    ['EG-W980-18', '960 ST7', 'Plokštė', 'Karkasas', 18, 2800, 2070, 'Ne', 'm²', 9.2, 0, 'Tiekėjas UAB', 'Egger', 'PAVYZDYS — ištrinkite'],
    ['HDF-3-W', 'HDF 3mm balta', 'Plokštė', 'Nugara', 3, 2800, 2070, 'Ne', 'lakštas', 14.0, 0, '', '', 'PAVYZDYS — ištrinkite'],
    ['ABS-08-22', '0,8mm ABS', 'Briauna', '', 0.8, None, 22, '', 'm', 0.35, 0, '', 'Rehau', 'PAVYZDYS — ištrinkite'],
    ['WT-LMDP38', 'LMDP 38mm', 'Stalviršis', 'Stalviršis', 38, 4100, 600, 'Taip', 'm', 32.0, 0, '', 'Egger', 'PAVYZDYS — ištrinkite'],
]
HW_EX = [
    ['71B3550', 'BLUM LANKSTAI', 'Lankstai', 'vnt', 4.6, 10, 'Tiekėjas UAB', 'Blum', 'PAVYZDYS — ištrinkite'],
    ['TBX-M-500', 'BLUM TANDEMBOX', 'Stalčių sistemos', 'kompl.', 38.0, 10, '', 'Blum', 'PAVYZDYS — ištrinkite'],
    ['LEG-100', 'Reguliuojama koja 100mm', 'Kojos', 'vnt', 0.65, 0, '', '', 'PAVYZDYS — ištrinkite'],
]


def sheet(wb, title, cols, examples, subtitle):
    ws = wb.create_sheet(title)
    ws.sheet_view.showGridLines = False
    n = len(cols)
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=n)
    ws['A1'] = 'Dėdės Baldai · Kainynas — ' + title
    ws['A1'].font = Font(name='Calibri', size=15, bold=True, color=INK)
    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=n)
    ws['A2'] = subtitle
    ws['A2'].font = Font(name='Calibri', size=10, color=MUTED)
    ws.row_dimensions[1].height = 24
    ws.row_dimensions[3].height = 34
    for i, (h, w, req, lst, fmt, note) in enumerate(cols, 1):
        c = ws.cell(row=3, column=i, value=h + (' *' if req else ''))
        c.font = Font(name='Calibri', size=10, bold=True, color='FFFFFF')
        c.fill = REQ_FILL if req else HEAD_FILL
        c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        c.border = BOX
        ws.column_dimensions[get_column_letter(i)].width = w
        if note:
            from openpyxl.comments import Comment
            c.comment = Comment(note, 'Kainynas'); c.comment.width = 260; c.comment.height = 70
        for r in range(4, 1004):
            cell = ws.cell(row=r, column=i)
            cell.number_format = fmt
            cell.border = BOX
            cell.font = Font(name='Calibri', size=10, color=INK)
            if fmt != '@': cell.alignment = Alignment(horizontal='right')
        if lst:
            col = get_column_letter(i)
            dv = DataValidation(type='list', formula1='=Sarasai!$%s$2:$%s$%d' % (LISTCOL[lst], LISTCOL[lst], len(LISTS[lst]) + 1),
                                allow_blank=True, showErrorMessage=True, errorTitle='Netinkama reikšmė',
                                error='Pasirinkite iš sąrašo.', promptTitle=h[:32], prompt=(note or '')[:250], showInputMessage=bool(note))
            dv.add('%s4:%s1003' % (col, col)); ws.add_data_validation(dv)
        elif fmt != '@':
            col = get_column_letter(i)
            dv = DataValidation(type='decimal', operator='greaterThanOrEqual', formula1='0', allow_blank=True, showErrorMessage=True,
                                errorTitle='Skaičius', error='Įveskite skaičių (0 arba daugiau).')
            dv.add('%s4:%s1003' % (col, col)); ws.add_data_validation(dv)
    for k, row in enumerate(examples):
        for i, v in enumerate(row, 1):
            c = ws.cell(row=4 + k, column=i, value=v)
            c.fill = EX_FILL
            c.font = Font(name='Calibri', size=10, color=MUTED, italic=True)
    ws.freeze_panes = 'C4'
    ws.auto_filter.ref = 'A3:%s1003' % get_column_letter(n)
    ws.print_title_rows = '3:3'
    ws.page_setup.orientation = 'landscape'; ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    return ws


LISTCOL = {}
wb = Workbook()
info = wb.active
info.title = 'Instrukcija'
lists = wb.create_sheet('Sarasai')
for j, (k, vals) in enumerate(LISTS.items(), 1):
    col = get_column_letter(j); LISTCOL[k] = col
    lists.cell(row=1, column=j, value=k).font = Font(bold=True)
    for r, v in enumerate(vals, 2): lists.cell(row=r, column=j, value=v)
lists.sheet_state = 'hidden'
sheet(wb, 'Medžiagos', MAT_COLS, MAT_EX, 'Plokštės, briaunos, stalviršiai. Pildykite nuo 4 eilutės; * — privalomi stulpeliai. Stulpelių pavadinimų nekeiskite.')
sheet(wb, 'Furnitūra', HW_COLS, HW_EX, 'Jūsų furnitūra: lankstai, stalčių sistemos, kojos, rankenos… Pildykite nuo 4 eilutės; * — privalomi stulpeliai.')
wb.move_sheet('Sarasai', offset=2)

# ---- instructions
info.sheet_view.showGridLines = False
info.column_dimensions['A'].width = 3
info.column_dimensions['B'].width = 26
info.column_dimensions['C'].width = 92
rows = [
    ('title', 'Dėdės Baldai · Kainyno šablonas'),
    ('sub', 'Vienas failas visoms programoms: Pasiūlymai, Spintelių kūrėjas, Nesting, ShopFlow.'),
    ('gap', ''),
    ('h', 'Kaip naudoti'),
    ('kv', ('1. Užpildykite', 'Lapus „Medžiagos“ ir „Furnitūra“ nuo 4 eilutės. Stulpeliai su * — privalomi. Pilkos eilutės — pavyzdžiai (neimportuojamos, galite ištrinti).')),
    ('kv', ('2. Importuokite', 'Bet kurioje programoje: „Importuoti kainyną“ → pasirinkite šį failą → peržiūrėkite → „Importuoti“.')),
    ('kv', ('3. Bendras kainynas', 'Vadovo importuotas kainynas išsaugomas debesyje. Kitos programos jį pritaiko vienu mygtuku — failo antrą kartą įkelti nereikia.')),
    ('gap', ''),
    ('h', 'Kaip atpažįstamos eilutės'),
    ('kv', ('Kodas', 'Jei nurodytas — eilutė atnaujina tą patį kodą turinčią medžiagą / furnitūrą.')),
    ('kv', ('Pavadinimas', 'Jei kodo nėra — atpažįstama pagal pavadinimą (didžiosios / mažosios raidės ir lietuviškos raidės nesvarbu). Pavadinimas turi būti toks, kokį naudojate programose.')),
    ('kv', ('Nauji', 'Ko programoje dar nėra — pridedama. Kas yra — kaina ir duomenys atnaujinami. Niekas neištrinama.')),
    ('gap', ''),
    ('h', 'Medžiagos'),
    ('kv', ('Tipas', 'Plokštė — LMDP, MDF, HDF, fanera…; Briauna — kraštų juosta (kaina už m); Stalviršis; Kita.')),
    ('kv', ('Mato vnt. ir kaina', 'm² — kaina už m²; lakštas — kaina už visą lakštą (m² kaina skaičiuojama iš Ilgio × Pločio); m — už metrą (briaunos, stalviršiai); vnt — už vienetą.')),
    ('kv', ('Storis, Ilgis, Plotis', 'Milimetrais. Plokštėms — lakšto dydis (Nesting, Spintelių kūrėjas). Briaunai: Storis = juostos storis, Plotis = juostos plotis.')),
    ('kv', ('Tekstūros kryptis', 'Taip — detalės nesukamos išdėstant (Nesting, Spintelių kūrėjas).')),
    ('kv', ('Paskirtis', 'Pasiūlymuose tampa kategorija: Fasadas → FASADAS, Karkasas / Stalčiai → KARKASAS, kita → KITA.')),
    ('gap', ''),
    ('h', 'Furnitūra'),
    ('kv', ('Grupė', 'Lankstai, Stalčių sistemos, Bėgeliai, Pakėlimo mechanizmai, Kojos, Rankenos, Tvirtinimas, Apšvietimas, Kita.')),
    ('kv', ('Kaina', 'Už mato vienetą, be PVM. Nuolaida % atimama importuojant.')),
    ('gap', ''),
    ('h', 'Kur kas atsiduria'),
    ('kv', ('Pasiūlymai', 'Medžiagos → „Medžiagų kainoraščiai“; furnitūra → „Įkainiai“ (furnitūros kainos).')),
    ('kv', ('Spintelių kūrėjas', 'Administratoriaus režime: medžiagų €/m², briaunų €/m, furnitūros €/vnt; plokščių, briaunų, stalviršių sąrašai ir lakšto dydžiai.')),
    ('kv', ('Nesting', 'Plokščių lakšto dydis, storis, tekstūros kryptis ir €/m² — pagal medžiagos pavadinimą ar kodą.')),
    ('kv', ('ShopFlow', 'Sandėlio prekės (kodas, pavadinimas, mato vnt., tiekėjas). Kainos ShopFlow nerodomos.')),
]
r = 1
for kind, v in rows:
    if kind == 'title':
        info.cell(row=r, column=2, value=v).font = Font(size=18, bold=True, color=INK); info.row_dimensions[r].height = 30
    elif kind == 'sub':
        info.cell(row=r, column=2, value=v).font = Font(size=11, color=MUTED)
    elif kind == 'h':
        c = info.cell(row=r, column=2, value=v); c.font = Font(size=12, bold=True, color=ACC); info.row_dimensions[r].height = 22
    elif kind == 'kv':
        a = info.cell(row=r, column=2, value=v[0]); a.font = Font(size=10.5, bold=True, color=INK); a.alignment = Alignment(vertical='top')
        b = info.cell(row=r, column=3, value=v[1]); b.font = Font(size=10.5, color=INK); b.alignment = Alignment(wrap_text=True, vertical='top')
        info.row_dimensions[r].height = 15 * max(1, (len(v[1]) // 95) + 1)
    r += 1
info.page_setup.orientation = 'landscape'; info.page_setup.fitToWidth = 1; info.page_setup.fitToHeight = 0
info.sheet_properties.pageSetUpPr.fitToPage = True
wb.active = wb.sheetnames.index('Medžiagos')
wb.properties.title = 'Dėdės Baldai kainynas'
wb.properties.creator = 'Dėdės Baldai'
os.makedirs(os.path.dirname(OUT), exist_ok=True)
wb.save(OUT)
print('wrote', OUT)
