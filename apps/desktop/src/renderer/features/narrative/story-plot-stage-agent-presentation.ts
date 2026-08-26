export function plotStageRunFailureMessage(errorCode: string | null): string {
  if (errorCode === 'MODEL_OUTPUT_TRUNCATED') {
    return '回复超过模型单次输出上限。请减少本轮场景或节拍数量后重试。';
  }
  if (errorCode === 'TOOL_ARGUMENTS_REJECTED') {
    return 'AI 返回的结构没有通过校验，请调整要求后重试。';
  }
  return '这次没有生成候选，请重新发送。';
}
