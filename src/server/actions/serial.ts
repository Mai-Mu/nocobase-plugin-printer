import type { Context } from '@nocobase/actions';
import type { Id, PrintGroup } from '../../common/contracts';
import type { SerialConfig, SerialPreview } from '../../common/serial';
import { singleLabel } from '../../common/serial';
import { readPath } from '../../common/resolve';
import { renderLimits } from '../../common/render';
import { businessTable, checkPath, visibleRows } from './data';
import { detailsError, fail, invalidSource, pathName, readName } from './validation';

export function readSerialConfig(ctx: Context, target: string, input: SerialConfig): SerialConfig {
  const sourceCollection = readName(ctx, input.sourceCollection);
  const fieldName = pathName(ctx, input.fieldName);
  const links = fieldName.split('.');
  if (links.pop() !== 'id' || !links.length) fail(ctx, 400, 'Serial.Path');
  let table = businessTable(ctx, sourceCollection);
  if (table.model.primaryKeyAttribute !== 'id') fail(ctx, 400, 'SDK.PrimaryKey');
  let multiple = false;
  for (const key of links) {
    const link = table.model.associations[key];
    if (!link) fail(ctx, 400, 'Serial.Path');
    multiple ||= !!link.isMultiAssociation || table.getField(key)?.type === 'belongsToArray';
    table = businessTable(ctx, link.target.name);
  }
  if (!multiple || table.name !== target || table.model.primaryKeyAttribute !== 'id') fail(ctx, 400, 'Serial.Path');
  const config: SerialConfig = { sourceCollection, fieldName };
  if (input.groupField) {
    config.groupField = pathName(ctx, input.groupField);
    checkPath(ctx, sourceCollection, config.groupField);
    let parent = businessTable(ctx, sourceCollection);
    for (const key of config.groupField.split('.')) {
      const link = parent.model.associations[key];
      if (!link) break;
      if (link.isMultiAssociation || parent.getField(key)?.type === 'belongsToArray') invalidSource(ctx);
      parent = businessTable(ctx, link.target.name);
    }
  }
  if (input.labelField) {
    config.labelField = pathName(ctx, input.labelField);
    if (
      config.labelField.includes('.') ||
      !table.model.rawAttributes[config.labelField] ||
      ['array', 'json', 'jsonb', 'object', 'virtual', 'password'].includes(table.getField(config.labelField)?.type)
    )
      invalidSource(ctx);
    checkPath(ctx, target, config.labelField);
  }
  if (input.labelTitle != null && (typeof input.labelTitle !== 'string' || input.labelTitle.trim()))
    config.labelTitle = readName(ctx, input.labelTitle);
  return config;
}

function caption(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value).trim().slice(0, 255)
    : '';
}

// 只沿指定关联按层批量读取。任何一张工单没有有效序列号都停止，跨工单重号归第一次出现的工单。
export async function expandSerials(ctx: Context, target: string, sourceIds: Id[], raw: SerialConfig) {
  const config = readSerialConfig(ctx, target, raw);
  const { sourceCollection, fieldName, groupField, labelField, labelTitle } = config;
  const path = fieldName.slice(0, -3);
  const fields = [fieldName, groupField, labelField && path + '.' + labelField].filter(Boolean);
  const rows = await visibleRows(ctx, sourceCollection, sourceIds, fields, {
    restrictFields: true,
    serialTable: target,
  });
  const serial: SerialPreview = { labelTitle, groups: [] };
  const ids: Id[] = [];
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const [i, row] of rows.entries()) {
    const records = [readPath(row, path)].flat(Infinity);
    if (
      !records.length ||
      records.some((item) =>
        typeof item?.id === 'string' ? !item.id.trim() || item.id.length > 255 : !Number.isSafeInteger(item?.id),
      )
    ) {
      missing.push(String(i + 1) + ' (ID ' + sourceIds[i] + ')');
      continue;
    }
    const labels: SerialPreview['groups'][number]['labels'] = [];
    for (const record of records) {
      const { id } = record;
      if (seen.has(String(id))) continue;
      seen.add(String(id));
      if (ids.length >= renderLimits.records) fail(ctx, 413, 'Export.RecordLimit');
      ids.push(id);
      labels.push({
        id,
        text:
          (labelField && caption(record[labelField])) || caption(record.code) || caption(record.barcode) || String(id),
      });
    }
    if (labels.length)
      serial.groups.push({
        sourceId: sourceIds[i],
        title: caption(readPath(row, groupField)) || String(i + 1),
        labels,
      });
  }
  if (missing.length) detailsError(ctx, 'Serial.Missing', missing);
  if (!ids.length) fail(ctx, 400, 'Serial.Missing');
  return { ids, serial };
}

/** 两种入口共用按来源的连续张号。普通前置拆分只展示一组，工单维持已有分组。 */
export function labelPreview(
  targets: Id[],
  rows: Record<string, any>[],
  ids: Id[],
  copies: number[],
  serial?: SerialPreview,
): SerialPreview {
  const totals = new Map<string, number>();
  ids.forEach((id, i) => totals.set(String(id), (totals.get(String(id)) || 0) + copies[i]));
  if (serial) {
    for (const group of serial.groups) for (const label of group.labels) label.copies = totals.get(String(label.id));
    return serial;
  }
  const labels = targets.map((id, index) => {
    const code = caption(rows[index].code);
    const text = code ? code + ' (' + id + ')' : String(id);
    return { id, text, copies: totals.get(String(id)) };
  });
  return { split: true, groups: [{ sourceId: targets[0], title: '', labels }] };
}

export function applyLabelChoice(ctx: Context, groups: PrintGroup[], ids: Id[], serial: SerialPreview, choice: any) {
  if (choice === undefined) return { groups, ids };
  if (!serial || !choice || Object.keys(choice).some((k) => k !== 'id' && k !== 'copy'))
    fail(ctx, 400, 'Serial.Choice');
  const group = singleLabel(groups, choice);
  if (!group) fail(ctx, 400, 'Serial.Choice');
  return { groups: [group], ids: group.ids };
}
