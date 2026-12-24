CREATE INDEX decision_continuity_pair ON decision_records(
  scope_ref,
  json_extract(data_json, '$.record.request.first.claimRef'),
  json_extract(data_json, '$.record.request.second.claimRef')
) WHERE json_extract(data_json, '$.record.request.scenario') = 'continuity';
