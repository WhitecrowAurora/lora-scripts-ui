// SPDX-License-Identifier: LicenseRef-PolyFormNoncommercial-1.0.0
import { all, when, oneOf, swapEnabled } from '../schemaCommon.js';
import { createSectionDecorator, createSectionAppendContext } from './enhancementHelpers.js';

const NON_DIFFUSION_TYPES = new Set(['yolo', 'aesthetic-scorer', 'pixel-head']);

const PIPELINE_ACTIVE = when('pipeline_parallel_enabled', true);
const SLIDING_ACTIVE = when('block_swap_sliding_window_enabled', true);
const VORTEX_ACTIVE = when('vortex_active_rematerialization_enabled', true);
const SPILL_ACTIVE = when('tiered_residency_spill_enabled', true);

export const withHardwareParallelEnhancements = createSectionDecorator((sections, typeId) => {
  if (NON_DIFFUSION_TYPES.has(typeId)) return sections;
  const ctx = createSectionAppendContext(sections);
  const { existingKeys, appendToAnchor, appendToSectionId, addSection } = ctx;

  // 1. Multi-GPU Pipeline Parallel + Sequence Parallel + FP8 Full-FT + INT8 GEMM
  const parallelFields = [
    {
      key: 'pipeline_parallel_enabled', type: 'boolean', defaultValue: false,
      label: '启用流水线并行 (Pipeline Parallel)', label_en: 'Pipeline parallel',
      desc: '将模型按层切分到多张 GPU 并以微批次流水线并行前向/反向。适合单卡装不下的超大底座微调。',
      desc_en: 'Split transformer layers across multiple GPUs with micro-batch pipelining.',
    },
    {
      key: 'pipeline_parallel_chunks', type: 'number', defaultValue: 2, min: 1, max: 64, step: 1,
      label: '流水线微批次切分数', label_en: 'Pipeline micro-batch chunks',
      desc: '每步拆分执行的微批次数；越大流水线气泡越小但需要对应 Batch 支撑。',
      desc_en: 'Number of micro-batches per pipeline step.',
      visibleWhen: PIPELINE_ACTIVE,
    },
    {
      key: 'pipeline_parallel_split_points', type: 'string', defaultValue: '',
      label: '流水线手动切分点（可选）', label_en: 'Pipeline split points',
      desc: '逗号分隔的层名切分边界；留空则按参数量/层数自动均衡分配到各 GPU。',
      desc_en: 'Optional comma-separated module names for manual split; blank balances automatically.',
      visibleWhen: PIPELINE_ACTIVE,
    },
    {
      key: 'sequence_parallel', type: 'boolean', defaultValue: false,
      label: '启用序列并行 (Sequence Parallel)', label_en: 'Sequence parallel',
      desc: '沿序列/Token 维度在多卡进程组间切分计算；目前仅对支持的原生分支（如 Krea2 等）在多卡环境下启用。',
      desc_en: 'Shard sequence tokens across distributed world ranks when supported.',
    },
  ];
  if (!appendToSectionId('distributed-settings', parallelFields)) {
    appendToSectionId(['system-settings', 'advanced-settings'], parallelFields);
  }

  // FP8 full-finetune + INT8 Keep-W8 GEMM
  const precisionFields = [];
  if (typeId?.includes('finetune') || typeId === 'sd-dreambooth') {
    precisionFields.push(
      {
        key: 'fp8_training_mode', type: 'select', defaultValue: 'off',
        label: '全量微调 FP8 训练模式', label_en: 'Full-finetune FP8 mode',
        desc: '标准全参微调的原生 FP8 线性层转换（torchao float8）；LoRA 量化请用下方权重压缩/keep-W8。',
        desc_en: 'Native FP8 linear training for full finetune routes.',
        options: [
          { value: 'off', label: '关闭 (BF16/FP16)' },
          { value: 'standard', label: 'Standard（TorchAO Float8）' },
        ],
      },
      {
        key: 'fp8_training_provider', type: 'select', defaultValue: 'torchao',
        label: 'FP8 训练后端提供方', label_en: 'FP8 provider',
        desc: '全参 FP8 所使用的底层核实现。', desc_en: 'Backend provider for FP8 full finetune.',
        options: [{ value: 'torchao', label: 'TorchAO' }],
        visibleWhen: (c) => c.fp8_training_mode && c.fp8_training_mode !== 'off',
      },
      {
        key: 'fp8_training_enable_fsdp_float8_all_gather', type: 'boolean', defaultValue: false,
        label: 'FSDP Float8 All-Gather 通信优化', label_en: 'FSDP Float8 all-gather',
        desc: '配合 FSDP2 多卡时用 Float8 传递权重以节省多卡通信带宽。',
        desc_en: 'Enable float8 all-gather when combined with FSDP2.',
        visibleWhen: (c) => c.fp8_training_mode && c.fp8_training_mode !== 'off',
      },
    );
  }
  precisionFields.push({
    key: 'int8_gemm_mode', type: 'select', defaultValue: 'off',
    label: 'INT8 矩阵乘模式 (Keep-W8)', label_en: 'INT8 GEMM mode',
    desc: '冻结底座保持 INT8 时选择计算路径：w8a16 可省约 58% 峰值显存但单步较慢；off 沿用反量化或 oracle 默认路径。',
    desc_en: 'Keep-W8 matmul mode: w8a16 saves significant VRAM at higher step latency.',
    options: [
      { value: 'off', label: '关闭 / Oracle 默认' },
      { value: 'w8a16', label: 'W8A16（极致省显存）' },
      { value: 'w8a8', label: 'W8A8（INT8 激活）' },
      { value: 'pure_torch', label: 'Pure PyTorch（纯参考实现）' },
    ],
  });
  if (!appendToSectionId(['quantization-settings', 'speed-settings', 'cache-runtime-settings'], precisionFields)) {
    appendToSectionId(['advanced-settings', 'system-settings'], precisionFields);
  }

  // 2. Ring Block Offload / Sliding Window / SDXL Stage Mask / Vortex / Tiered Spill / AMD / Channels Last / TE Offload
  appendToAnchor(['tiered_residency_spill_enabled'], [
    {
      key: 'tiered_residency_spill_ram_watermark_pct', type: 'number', defaultValue: 85.0, min: 50, max: 98, step: 1,
      label: '主机内存溢出水位线 (%)', label_en: 'Host RAM watermark (%)',
      desc: '超过该主机内存占用百分比将停止常驻锁页，避免系统 SWAP 骤降；超过 85% 属专家高风险调节。',
      desc_en: 'Stop retaining host RAM weight pages beyond this system memory percentage.',
      visibleWhen: SPILL_ACTIVE,
    },
    {
      key: 'tiered_residency_spill_ram_budget_gb', type: 'number', defaultValue: 0.0, min: 0, step: 1,
      label: '溢出内存显式上限 (GB)', label_en: 'Spill RAM budget (GB)',
      desc: '大于 0 时直接限定可用于溢出缓存的主机内存容量；0 表示由水位线自动推导。',
      desc_en: 'Explicit host RAM cap in GB; 0 derives from watermark.',
      visibleWhen: SPILL_ACTIVE,
    },
    {
      key: 'tiered_residency_spill_burst_reserve_gb', type: 'number', defaultValue: 0.0, min: 0, step: 0.5,
      label: '突发增长保留内存 (GB)', label_en: 'Spill burst reserve (GB)',
      desc: '为前向/解码瞬时峰值预留的防抖内存；0 默认取 max(1.5 GB, 总内存 10%)。',
      desc_en: 'Safety host RAM headroom for burst allocations; 0 = auto.',
      visibleWhen: SPILL_ACTIVE,
    },
  ]);

  const memOffloadFields = [
    {
      key: 'block_offload_ring_enabled', type: 'boolean', defaultValue: false,
      label: '启用固定 GPU 环形槽位卸载', label_en: 'Ring-buffer block offload',
      desc: '为冻结块启用固定槽位环形预取与异步上传；若对应家族开启了 prefill 则由 prefill 接管。',
      desc_en: 'Fixed GPU slot ring buffer for staged block offloading.',
    },
    {
      key: 'block_swap_sliding_window_enabled', type: 'boolean', defaultValue: false,
      label: '启用滑动窗口块驻留', label_en: 'Sliding-window block swap',
      desc: '保留连续若干个块在显卡上并随推理推进滑动，每步每块仅传一次；与显式精度交换互斥。',
      desc_en: 'Keep a sliding window of consecutive blocks GPU-resident.',
    },
    {
      key: 'block_swap_sliding_window_size', type: 'number', defaultValue: 3, min: 1, max: 32, step: 1,
      label: '滑动窗口保留块数', label_en: 'Sliding-window size',
      desc: '在显存中保持常驻的连续块数量。', desc_en: 'Number of consecutive GPU-resident blocks.',
      visibleWhen: SLIDING_ACTIVE,
    },
    {
      key: 'vortex_active_rematerialization_enabled', type: 'boolean', defaultValue: false,
      label: '启用 Vortex 主动重物化防 OOM', label_en: 'Vortex active rematerialization',
      desc: '显存接近安全余量时按策略主动释放并重算可恢复张量，减少极端显存尖峰崩盘。',
      desc_en: 'Actively rematerialize buffers when free VRAM approaches the safety reserve.',
    },
    {
      key: 'vortex_safety_reserve_mb', type: 'number', defaultValue: 0.0, min: 0, step: 128,
      label: 'Vortex 安全显存余量 (MB)', label_en: 'Vortex safety reserve (MB)',
      desc: '触发主动重物化保留的最小显存缓冲（MB）；0 使用引擎默认策略。',
      desc_en: 'VRAM safety headroom in MB for Vortex rematerialization.',
      visibleWhen: VORTEX_ACTIVE,
    },
  ];
  if (typeId?.startsWith('sdxl') && existingKeys.has('swap_granularity')) {
    memOffloadFields.push({
      key: 'block_swap_stage_mask', type: 'csvMultiSelect', defaultValue: '',
      label: 'SDXL BlockSwap 作用阶段', label_en: 'SDXL BlockSwap stages',
      desc: '可选限定 BlockSwap 只作用于 down / mid / up 哪些 UNet 阶段；全部不选保留引擎默认策略。',
      desc_en: 'Optionally restrict SDXL block swap to down, mid, or up stages.',
      options: [
        { value: 'down', label: 'Down（下采样块）' },
        { value: 'mid', label: 'Mid（中间块）' },
        { value: 'up', label: 'Up（上采样块）' },
      ],
      visibleWhen: swapEnabled,
    });
  }

  if (!appendToSectionId(['memory-offload-settings', 'h3-memory-settings', 'wan22-offload-settings', 'krea2-offload-settings', 'cache-runtime-settings'], memOffloadFields)) {
    appendToSectionId('speed-settings', memOffloadFields);
  }

  // General speed / AMD / Channels Last / TE Convergence Offload
  const speedExtras = [
    {
      key: 'opt_channels_last', type: 'boolean', defaultValue: false,
      label: '启用 Channels Last 内存布局', label_en: 'Channels-last memory format',
      desc: '对卷积骨干网络启用 NHWC/channels_last 排布，可提升 Conv 密集型模型（如 SD1.5/SDXL）GPU 缓存命中率。',
      desc_en: 'Use torch.channels_last layout to speed up Conv-heavy UNets.',
    },
    {
      key: 'text_encoder_offload_after_convergence', type: 'boolean', defaultValue: false,
      label: '文本编码器收敛后自动卸载 CPU', label_en: 'Offload TE after convergence',
      desc: '仅当正在微调文本编码器时有效：双探测确认 TE 收敛后单向冻结并卸载至 CPU 以释放显存。',
      desc_en: 'When training the TE, freeze and offload it to CPU once convergence detectors trigger.',
    },
    {
      key: 'amd_empty_cache_interval', type: 'number', defaultValue: 0, min: 0, max: 500, step: 1,
      label: 'AMD ROCm 缓存清理间隔步数', label_en: 'AMD cache clear interval',
      desc: '0 为关闭以保留 ROCm 分配器性能；>0 时每隔 N 步触发一次显存碎片回收（仅建议 AMD 显卡排障使用）。',
      desc_en: 'Empty allocator cache every N steps on AMD ROCm; 0 preserves caching.',
      visibleWhen: when('performance_expert_mode', true),
    },
    {
      key: 'amd_sdpa_slice_trigger_gb', type: 'number', defaultValue: 0.0, min: 0, step: 0.5,
      label: 'AMD SDPA 自动切片触发显存阈值 (GB)', label_en: 'AMD SDPA slice trigger (GB)',
      desc: '大于 0 时当单步注意力估计显存超过阈值自动切片以避开 ROCm 大矩阵 OOM。',
      desc_en: 'Trigger SDPA slicing above this estimated attention GB on AMD.',
      visibleWhen: when('performance_expert_mode', true),
    },
    {
      key: 'amd_sdpa_slice_target_gb', type: 'number', defaultValue: 0.0, min: 0, step: 0.25,
      label: 'AMD SDPA 切片单块目标显存 (GB)', label_en: 'AMD SDPA slice target (GB)',
      desc: '触发 SDPA 切片后每片控制的目标显存占用大小（GB）。',
      desc_en: 'Target GB per slice once AMD SDPA slicing triggers.',
      visibleWhen: all(when('performance_expert_mode', true), (c) => Number(c.amd_sdpa_slice_trigger_gb) > 0),
    },
  ];
  if (!appendToSectionId('speed-settings', speedExtras)) {
    if (!appendToSectionId('compile-settings', speedExtras)) {
      addSection({
        id: 'hardware-tuning-enhancements', tab: 'speed', title: '硬件布局与卸载微调',
        description: 'Channels-Last 布局、TE 收敛后卸载与 AMD ROCm 专项显存调度。',
        fields: speedExtras,
      });
    }
  }

  return ctx.finalize();
});
