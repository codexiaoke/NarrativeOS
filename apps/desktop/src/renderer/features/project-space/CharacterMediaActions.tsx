import { useRef, useState } from 'react';
import type { MediaGenerationWorkspace } from '@narrativeos/contracts';
import type { ProjectSpaceBridge } from './project-space-model';
import css from './CharacterMediaActions.module.css';

type Job = MediaGenerationWorkspace['jobs'][number];

export function CharacterMediaActions({
  bridge,
  projectId,
  character,
  role,
  job,
  candidate,
  outdated = false,
  onRefresh,
  onRequestAgent,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly projectId: string;
  readonly character: string;
  readonly role: string;
  readonly job?: Job | undefined;
  readonly candidate?: Job['candidates'][number] | undefined;
  readonly outdated?: boolean;
  readonly onRefresh: () => Promise<void>;
  readonly onRequestAgent?: ((text: string) => void) | undefined;
}) {
  const lock = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [instruction, setInstruction] = useState('');
  const active = job !== undefined && !['completed', 'failed', 'canceled'].includes(job.status);
  const visibleNotice =
    notice === '已提交后台生成，图片会自动出现在这里。' && job?.status === 'completed'
      ? '图片已生成，请查看候选。'
      : notice;
  const run = async (label: string, action: () => Promise<unknown>, success: string) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(label);
    setNotice(null);
    try {
      await action();
      setNotice(success);
      // A refresh failure must never invite repeating a successful mutation.
      await onRefresh().catch(() => undefined);
    } catch {
      setNotice('这次操作未完成。请稍后重试，或在对话中让 AI 帮你检查。');
    } finally {
      lock.current = false;
      setBusy(null);
    }
  };
  return (
    <div className={css.actions}>
      <div className={css.buttons}>
        {candidate !== undefined && job !== undefined ? (
          <button
            type="button"
            disabled={busy !== null || outdated || candidate.status !== 'pending'}
            onClick={() =>
              void run(
                '正在采用…',
                () =>
                  bridge.mediaGeneration.adoptCandidate({
                    assetId: null,
                    assetName: `${character} · ${role}`,
                    candidateId: candidate.id,
                    isPrimary: true,
                    projectId,
                    role: job.role,
                    targetId: job.targetId,
                    targetType: job.targetType,
                  }),
                '已采用为正式人物素材。',
              )
            }
          >
            {outdated ? '设定已更新' : candidate.status === 'adopted' ? '已采用' : '采用这张'}
          </button>
        ) : (
          <>
            {active ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void run(
                    '正在取消…',
                    () => bridge.mediaGeneration.cancelJob({ projectId, jobId: job.id }),
                    '已请求取消。',
                  )
                }
              >
                取消生成
              </button>
            ) : (
              <button
                type="button"
                disabled={busy !== null || bridge.mediaGeneration.generateCharacter === undefined}
                onClick={() =>
                  void run(
                    '正在提交…',
                    () =>
                      bridge.mediaGeneration.generateCharacter!({
                        projectId,
                        character,
                        role,
                        regenerate: true,
                        requestKey: crypto.randomUUID(),
                      }),
                    '已提交后台生成，图片会自动出现在这里。',
                  )
                }
              >
                {job === undefined ? '生成图片' : '重新生成'}
              </button>
            )}
            {onRequestAgent !== undefined && (
              <button type="button" disabled={busy !== null} onClick={() => setEditing(!editing)}>
                修改要求
              </button>
            )}
          </>
        )}
      </div>
      {editing && (
        <form
          className={css.edit}
          onSubmit={(event) => {
            event.preventDefault();
            if (!instruction.trim()) return;
            onRequestAgent?.(
              `请修改${character}的${role}图片要求：${instruction.trim()}。先更新这项提示词并说明变化，暂不生成图片。`,
            );
            setEditing(false);
            setInstruction('');
          }}
        >
          <textarea
            aria-label={`${character} · ${role}的修改要求`}
            placeholder="例如：保留衣服，动作更自然，不要大喊的表情"
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
          />
          <button type="submit" disabled={!instruction.trim()}>
            交给 AI 修改
          </button>
        </form>
      )}
      {(busy !== null || notice !== null) && <small role="status">{busy ?? visibleNotice}</small>}
    </div>
  );
}
