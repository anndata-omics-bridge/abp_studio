import { csvParse } from '../../shared/d3-dsv.js'
import type { Field, Row, RuleDocument, RuleOption, Table, Value } from '../types.js'
import { cellText, tableOf } from './tables.js'

// The Rules tab: one row per packaged rules.json, its input policy table by table.

/** Software whose name needs a word: the name a rule reads it under, and what it is. */
const SOFTWARE_NOTES: Record<string, string> = {
  pb_custom: 'ProteoBench\'s Custom format: a plain table any software\'s results can be put in for a ProteoBench upload.'
}

export const RULE_FIELDS: Field[] = [
  { name: 'software', description: `The quantification tool whose output the rule reads. ${Object.entries(SOFTWARE_NOTES).map(([name, note]) => `${name}: ${note}`).join(' ')}` },
  { name: 'versions', description: 'The software versions the rule reads: apb-catalog\'s label, such as 2.x, where it is published beside this viewer, then software_version_pattern, the regular expression a version from the parameter file must match for this rule to apply.' },
  { name: 'rule', description: 'The rules.json, as its path below apb2\'s packaged rule documents.' },
  { name: 'acquisition', description: 'The acquisition methods apb2\'s rule catalog lists the rule under.' },
  { name: 'levels', description: 'The levels the rule declares, one feature type each; click the row to see them.' },
  { name: 'shape', description: 'long: one row per sample and feature; wide: one row per feature, one column per sample and quantity.' },
  { name: 'extensions', description: 'The file extensions the rule reads.' },
  { name: 'preparation', description: 'A preparation step, a short Python function in apb2 that joins several tables or files into the table the rule describes. ' +
    'alphadia: joins AlphaDIA 1.12\'s intensity matrix with its precursor table. ' +
    'maxquant_evidence: gives each evidence.txt row the protein group that holds its leading razor protein, from proteinGroups.txt. ' +
    'maxquant_wide: joins MaxQuant\'s peptide and protein tables through their evidence IDs. ' +
    'metamorpheus: keeps FlashLFQ peaks of exactly one peptidoform and drops random-RT match-between-runs peaks. ' +
    'msangel: joins the Protein sets and Quantified peptide ions sheets on protein_set_id. ' +
    'wombat: drops and counts FlashLFQ peaks that name several peptides.' },
  { name: 'detection', description: 'How apb2 recognizes the tool\'s report when no parameter file is given: the columns it must have and must lack, and the acquisition method apb2 then assumes, DDA when one of the named columns is there.' },
  { name: 'parameter_file', description: 'required: conversion needs the tool\'s parameter file; none: the tool writes none.' },
  { name: 'file_version', description: 'The rule\'s own version, raised when its declarations change.' }
]

/** Distinct texts of `values`, in first-seen order, joined by ` | `. */
export function distinct (values: Value[]): string {
  return [...new Set(values.map(cellText).filter(text => text !== ''))].join(' | ')
}

function texts (value: Value | undefined): string[] {
  return Array.isArray(value) ? value.map(cellText) : []
}

/** How apb2 recognizes a report without a parameter file, in words: `has PG.TopN · DDA if it has
 * Ms1.Q.Value or Global.Ms1.Q.Value, otherwise DIA`. Fields it does not know are shown as stored. */
export function detectionText (detection: Value | undefined): string {
  if (typeof detection !== 'object' || detection === null || Array.isArray(detection)) return cellText(detection)
  const { required_columns: required, forbidden_columns: forbidden, acquisition_method: acquisition, ...rest } = detection
  const parts = [
    texts(required).length > 0 ? `has ${texts(required).join(', ')}` : '',
    texts(forbidden).length > 0 ? `lacks ${texts(forbidden).join(', ')}` : ''
  ]
  if (typeof acquisition === 'object' && acquisition !== null && !Array.isArray(acquisition)) {
    const { DDA_if_any_column: dda, otherwise, ...other } = acquisition
    const assumed = cellText(otherwise)
    parts.push(texts(dda).length > 0 ? `DDA if it has ${texts(dda).join(' or ')}, otherwise ${assumed}` : `acquisition method ${assumed}`, cellText(other))
  } else {
    parts.push(cellText(acquisition === undefined ? null : { acquisition_method: acquisition }))
  }
  parts.push(cellText(rest))
  return parts.filter(part => part !== '').join(' · ')
}

/** apb-catalog's version labels, `2.x` for `^2\..*`, by software and pattern, from its versions.csv. */
export type VersionLabels = Map<string, string>

const LABEL_KEY = '\u001f'

/** The labels of apb-catalog's versions.csv; none from a text without its columns. */
export function parseVersionLabels (text: string): VersionLabels {
  return new Map(csvParse(text).filter(row => row.software && row.software_version_pattern && row.version)
    .map(row => [`${row.software ?? ''}${LABEL_KEY}${row.software_version_pattern ?? ''}`, row.version ?? '']))
}

/** A rule's label, such as 2.x; empty where apb-catalog names none. */
export function versionLabel (rule: { software_name: string; software_version_pattern: string }, labels: VersionLabels): string {
  return labels.get(`${rule.software_name}${LABEL_KEY}${rule.software_version_pattern}`) ?? ''
}

/** A rule's versions as a table cell: its label beside its pattern, `2.x (^2\..*)`, or the pattern alone. */
export function versionsText (rule: { software_name: string; software_version_pattern: string }, labels: VersionLabels): string {
  const label = versionLabel(rule, labels)
  return label === '' ? rule.software_version_pattern : `${label} (${rule.software_version_pattern})`
}

/** One row per document; a document with several tables joins their values. */
export function ruleRows (rules: RuleDocument[], labels: VersionLabels = new Map()): Table {
  const rows: Row[] = rules.map(rule => ({
    software: rule.software_name,
    versions: versionsText(rule, labels),
    rule: rule.rule,
    acquisition: rule.categories,
    levels: rule.levels,
    shape: distinct(rule.tables.map(table => table.input.shape ?? null)),
    extensions: distinct(rule.tables.map(table => table.input.extensions ?? null)),
    preparation: distinct(rule.tables.map(table => table.preparation)),
    detection: distinct(rule.tables.map(table => detectionText(table.input.without_parameter_file))),
    parameter_file: rule.parameter_file,
    file_version: rule.file_version
  }))
  return tableOf(rows, RULE_FIELDS.map(field => field.name))
}

/** A rule as the rule list shows it: software, version label and pattern, then its levels, and its
 * acquisition methods, shape, extensions and parameter file, and what the software is where its name
 * needs a word. */
export function ruleOption (rule: RuleDocument, labels: VersionLabels = new Map()): RuleOption {
  const input = [
    rule.categories.join(', '),
    distinct(rule.tables.map(table => table.input.shape ?? null)),
    distinct(rule.tables.map(table => table.input.extensions ?? null)),
    `parameter file ${rule.parameter_file}`
  ]
  return {
    rule: rule.rule,
    software: rule.software_name,
    version: versionLabel(rule, labels),
    versions: rule.software_version_pattern,
    levels: rule.levels,
    details: [rule.levels.join(', '), input.filter(text => text !== '').join(' · '), ...(SOFTWARE_NOTES[rule.software_name] === undefined ? [] : [SOFTWARE_NOTES[rule.software_name] ?? ''])]
  }
}
