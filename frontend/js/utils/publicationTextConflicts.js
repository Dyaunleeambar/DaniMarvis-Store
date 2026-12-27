const ONE_HOUR_MS = 60 * 60 * 1000;
const RELEVANT_DESTINATION_STATUSES = new Set(['pending', 'published', 'error']);

function normalizeText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

function timestamp(value) {
  if (!value) return null;
  const parsed = new Date(String(value).replace(' ', 'T')).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function destinationsByGroup(event) {
  const byGroup = new Map();
  for (const destination of event.destinos || []) {
    if (!RELEVANT_DESTINATION_STATUSES.has(destination.status) || !destination.group_name) continue;
    const at = timestamp(
      destination.status === 'published' && destination.published_at
        ? destination.published_at
        : destination.scheduled_at,
    );
    if (at === null) continue;

    const key = destination.group_name.trim().toLocaleLowerCase();
    if (!key) continue;
    const current = byGroup.get(key);
    if (!current || at < current.at) {
      byGroup.set(key, { name: destination.group_name, at });
    }
  }
  return byGroup;
}

export function findPublicationTextConflicts(
  events,
  thresholdMs = ONE_HOUR_MS,
  resolveAccount = event => event.account_id || null,
) {
  const conflicts = new Map((events || []).map(event => [event.id, []]));
  const candidates = (events || [])
    .map(event => ({
      event,
      text: normalizeText(event.publish_text),
      account: resolveAccount(event),
      destinations: destinationsByGroup(event),
    }))
    .filter(candidate => candidate.text && candidate.destinations.size);

  for (let leftIndex = 0; leftIndex < candidates.length; leftIndex++) {
    const left = candidates[leftIndex];
    for (let rightIndex = leftIndex + 1; rightIndex < candidates.length; rightIndex++) {
      const right = candidates[rightIndex];
      if (left.text !== right.text) continue;
      if (left.account !== right.account) continue;

      for (const [groupKey, leftDestination] of left.destinations) {
        const rightDestination = right.destinations.get(groupKey);
        if (!rightDestination) continue;

        const differenceMs = Math.abs(leftDestination.at - rightDestination.at);
        if (differenceMs >= thresholdMs) continue;

        const minutes = Math.floor(differenceMs / 60000);
        const leftWarnings = conflicts.get(left.event.id);
        const rightWarnings = conflicts.get(right.event.id);
        leftWarnings.push({
          group_name: leftDestination.name,
          other_id: right.event.id,
          other_name: right.event.product_name || 'Publicación sin nombre',
          other_at: rightDestination.at,
          minutes,
        });
        rightWarnings.push({
          group_name: rightDestination.name,
          other_id: left.event.id,
          other_name: left.event.product_name || 'Publicación sin nombre',
          other_at: leftDestination.at,
          minutes,
        });
      }
    }
  }

  for (const warnings of conflicts.values()) {
    warnings.sort((a, b) => a.minutes - b.minutes || a.other_at - b.other_at);
  }
  return conflicts;
}
