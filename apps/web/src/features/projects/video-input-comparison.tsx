import { useEffect, useState } from 'react';
import { VideoInputsCompareOutputSchema, type VideoInputsCompareOutput, type VideoPlanSelection } from '@narrativeos/contracts/production/director';
import { api } from '@/lib/api-client';

export function VideoInputComparison({ scopeRef, left, right, revision }: { scopeRef: string; left: VideoPlanSelection; right: VideoPlanSelection; revision: string }) {
  const [result, setResult] = useState<VideoInputsCompareOutput>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController(); setResult(undefined); setError('');
    void api('/api/production/inputs/compare', { scopeRef, left, right }, VideoInputsCompareOutputSchema, controller.signal)
      .then(value => { if (!controller.signal.aborted) setResult(value); })
      .catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : '输入比较失败'); });
    return () => controller.abort();
  }, [scopeRef, left.planRef, left.planVersion, right.planRef, right.planVersion, revision]);
  if (error) return <p role="alert" className="text-xs">输入比较尚未完成：{error}</p>;
  if (!result || result.left.planRef !== left.planRef || result.left.planVersion !== left.planVersion || result.right.planRef !== right.planRef || result.right.planVersion !== right.planVersion) return <p role="status" className="text-xs">正在核对两个方案的准确输入…</p>;
  return <div className="space-y-1 text-xs"><p>已保存方案的差异：{result.changes.length ? result.changes.join('、') : result.unknowns.length ? '已有资料中未发现差异，仍有记录缺失' : '在已核对字段中未发现差异'}。</p>
    {result.unknowns.map(item => <p key={item} role="status">尚未核对：{item}</p>)}
    <p className="text-muted-foreground">随机种子、云端运行环境和实际执行结果需另行核对；这里不代表严格 A/B 或视频质量一致。</p>
  </div>;
}
