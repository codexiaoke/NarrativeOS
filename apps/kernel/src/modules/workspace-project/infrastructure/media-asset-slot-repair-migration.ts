export const MEDIA_ASSET_SLOT_REPAIR_MIGRATION_SQL = `
  CREATE TEMP TABLE _media_asset_slot_members AS
  WITH singly_bound_assets AS (
    SELECT
      b.project_id,
      b.target_type,
      b.target_id,
      b.role,
      b.binding_id,
      b.asset_id,
      b.is_primary,
      b.bound_at,
      a.name,
      a.media_kind,
      a.created_at,
      a.updated_at
    FROM media_asset_bindings b
    JOIN media_assets a ON a.asset_id = b.asset_id
    WHERE a.state = 'active'
      AND a.current_version_id IS NOT NULL
      AND (SELECT COUNT(*) FROM media_asset_bindings own WHERE own.asset_id = b.asset_id) = 1
  ),
  duplicate_slots AS (
    SELECT project_id, target_type, target_id, role, media_kind
    FROM singly_bound_assets
    GROUP BY project_id, target_type, target_id, role, media_kind
    HAVING COUNT(*) > 1
  )
  SELECT
    member.*,
    (
      SELECT canonical.asset_id
      FROM singly_bound_assets canonical
      WHERE canonical.project_id = member.project_id
        AND canonical.target_type = member.target_type
        AND canonical.target_id = member.target_id
        AND canonical.role = member.role
        AND canonical.media_kind = member.media_kind
      ORDER BY canonical.created_at, canonical.asset_id
      LIMIT 1
    ) AS canonical_asset_id
  FROM singly_bound_assets member
  JOIN duplicate_slots slot
    ON slot.project_id = member.project_id
    AND slot.target_type = member.target_type
    AND slot.target_id = member.target_id
    AND slot.role = member.role
    AND slot.media_kind = member.media_kind;

  CREATE TEMP TABLE _media_asset_version_rebuild AS
  SELECT
    v.version_id,
    member.canonical_asset_id,
    ROW_NUMBER() OVER (
      PARTITION BY member.canonical_asset_id
      ORDER BY v.created_at, v.version_id
    ) AS new_version_number,
    LAG(v.version_id) OVER (
      PARTITION BY member.canonical_asset_id
      ORDER BY v.created_at, v.version_id
    ) AS new_parent_version_id
  FROM media_asset_versions v
  JOIN _media_asset_slot_members member ON member.asset_id = v.asset_id;

  UPDATE media_asset_versions
  SET
    parent_version_id = NULL,
    version_number = 1000000 + (
      SELECT rebuild.new_version_number
      FROM _media_asset_version_rebuild rebuild
      WHERE rebuild.version_id = media_asset_versions.version_id
    )
  WHERE version_id IN (SELECT version_id FROM _media_asset_version_rebuild);

  UPDATE media_asset_versions
  SET asset_id = (
    SELECT rebuild.canonical_asset_id
    FROM _media_asset_version_rebuild rebuild
    WHERE rebuild.version_id = media_asset_versions.version_id
  )
  WHERE version_id IN (SELECT version_id FROM _media_asset_version_rebuild);

  UPDATE media_asset_versions
  SET
    parent_version_id = (
      SELECT rebuild.new_parent_version_id
      FROM _media_asset_version_rebuild rebuild
      WHERE rebuild.version_id = media_asset_versions.version_id
    ),
    version_number = (
      SELECT rebuild.new_version_number
      FROM _media_asset_version_rebuild rebuild
      WHERE rebuild.version_id = media_asset_versions.version_id
    )
  WHERE version_id IN (SELECT version_id FROM _media_asset_version_rebuild);

  UPDATE media_assets
  SET
    current_version_id = (
      SELECT rebuild.version_id
      FROM _media_asset_version_rebuild rebuild
      WHERE rebuild.canonical_asset_id = media_assets.asset_id
      ORDER BY rebuild.new_version_number DESC
      LIMIT 1
    ),
    name = (
      SELECT member.name
      FROM _media_asset_slot_members member
      WHERE member.canonical_asset_id = media_assets.asset_id
      ORDER BY member.updated_at DESC, member.asset_id
      LIMIT 1
    ),
    updated_at = (
      SELECT MAX(member.updated_at)
      FROM _media_asset_slot_members member
      WHERE member.canonical_asset_id = media_assets.asset_id
    )
  WHERE asset_id IN (
    SELECT DISTINCT canonical_asset_id FROM _media_asset_slot_members
  );

  DELETE FROM media_asset_bindings
  WHERE asset_id IN (
    SELECT asset_id
    FROM _media_asset_slot_members
    WHERE asset_id <> canonical_asset_id
  );

  UPDATE media_asset_bindings
  SET
    is_primary = 1,
    bound_at = (
      SELECT MAX(member.bound_at)
      FROM _media_asset_slot_members member
      WHERE member.canonical_asset_id = media_asset_bindings.asset_id
    )
  WHERE asset_id IN (
    SELECT DISTINCT canonical_asset_id FROM _media_asset_slot_members
  );

  DELETE FROM media_assets
  WHERE asset_id IN (
    SELECT asset_id
    FROM _media_asset_slot_members
    WHERE asset_id <> canonical_asset_id
  );

  DROP TABLE _media_asset_version_rebuild;
  DROP TABLE _media_asset_slot_members;
`;
