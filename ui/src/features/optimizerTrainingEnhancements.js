// SPDX-License-Identifier: LicenseRef-PolyFormNoncommercial-1.0.0
import { all, when, optimizerIs, lycorisNetworkSelected } from '../schemaCommon.js';
import { createSectionDecorator, createSectionAppendContext } from './enhancementHelpers.js';

const NON_DIFFUSION_TYPES = new Set(['yolo', 'aesthetic-scorer', 'pixel-head']);

const ADAMUON_ACTIVE = optimizerIs('AdaMuon');
const LOOKAHEAD_ACTIVE = when('use_lookahead', true);
const AUTOMAGIC_SWAP_ACTIVE = when('automagic_parameter_swapping_enabled', true);
const STEP_EXPERT_ACTIVE = when('step_expert_enabled', true);
const PAUSABLE_ACTIVE = when('tqdm_pausable_enabled', true);
const DORA_ACTIVE = (c) => Boolean(c.use_dora || c.lora_type === 'dora' || c.lycoris_algo === 'dora');
DORA_ACTIVE.deps = new Set(['use_dora', 'lora_type', 'lycoris_algo']);

const LOKR_ACTIVE = (c) => (
  (c.lora_type === 'lokr' || (lycorisNetworkSelected(c) && c.lycoris_algo === 'lokr'))
);
LOKR_ACTIVE.deps = new Set(['lora_type', 'network_module', 'lycoris_algo']);

const LOHA_ACTIVE = (c) => (
  (c.lora_type === 'loha' || (lycorisNetworkSelected(c) && c.lycoris_algo === 'loha'))
);
LOHA_ACTIVE.deps = new Set(['lora_type', 'network_module', 'lycoris_algo']);

const BW_ACTIVE = (c) => Boolean(c.enable_block_weights || c.lulynx_block_weight_enabled);
BW_ACTIVE.deps = new Set(['enable_block_weights', 'lulynx_block_weight_enabled']);

export const withOptimizerTrainingEnhancements = createSectionDecorator((sections, typeId) => {
  if (NON_DIFFUSION_TYPES.has(typeId)) return sections;
  const ctx = createSectionAppendContext(sections);
  const { existingKeys, appendToAnchor, appendToSectionId, addSection } = ctx;

  // 1. AdaMuon + Lookahead + Automagic++ Swapping + LR Rollback on optimizer section
  appendToAnchor(['optimizer_type', 'learning_rate'], [
    {
      key: 'adamuon_momentum', type: 'number', defaultValue: 0.95, min: 0, max: 0.9999, step: 0.01,
      label: 'AdaMuon 动量', label_en: 'AdaMuon momentum',
      desc: 'AdaMuon 2D 正交化分支的动量系数（仅选 AdaMuon 优化器时生效）。',
      desc_en: 'Momentum factor for AdaMuon orthogonalized 2D updates.',
      visibleWhen: ADAMUON_ACTIVE,
    },
    {
      key: 'adamuon_nesterov', type: 'boolean', defaultValue: true,
      label: 'AdaMuon Nesterov 动量', label_en: 'AdaMuon Nesterov',
      desc: '启用 Nesterov 加速动量。', desc_en: 'Use Nesterov momentum inside AdaMuon.',
      visibleWhen: ADAMUON_ACTIVE,
    },
    {
      key: 'adamuon_ns_steps', type: 'number', defaultValue: 5, min: 1, max: 20, step: 1,
      label: 'AdaMuon Newton-Schulz 步数', label_en: 'AdaMuon NS steps',
      desc: '正交化近似迭代次数，默认 5。', desc_en: 'Newton-Schulz orthogonalization iterations.',
      visibleWhen: ADAMUON_ACTIVE,
    },
    {
      key: 'adamuon_eps', type: 'number', defaultValue: 1e-8, min: 1e-12, step: 1e-8,
      label: 'AdaMuon Epsilon', label_en: 'AdaMuon eps',
      desc: '二阶矩数值稳定项。', desc_en: 'Numerical stability term for AdaMuon second moments.',
      visibleWhen: ADAMUON_ACTIVE,
    },
    {
      key: 'adamuon_beta1', type: 'number', defaultValue: 0.9, min: 0, max: 0.9999, step: 0.01,
      label: 'AdaMuon 回退 Beta1', label_en: 'AdaMuon fallback beta1',
      desc: '非 2D 参数走内置 AdamW 回退分支时的一阶矩衰减。',
      desc_en: 'First-moment decay for 1D/scalar fallback params.',
      visibleWhen: ADAMUON_ACTIVE,
    },
    {
      key: 'adamuon_beta2', type: 'number', defaultValue: 0.95, min: 0, max: 0.9999, step: 0.01,
      label: 'AdaMuon 回退 Beta2', label_en: 'AdaMuon fallback beta2',
      desc: '非 2D 参数走内置 AdamW 回退分支时的二阶矩衰减。',
      desc_en: 'Second-moment decay for 1D/scalar fallback params.',
      visibleWhen: ADAMUON_ACTIVE,
    },
    {
      key: 'use_lookahead', type: 'boolean', defaultValue: false,
      label: '启用 Lookahead 优化器包裹', label_en: 'Use Lookahead wrapper',
      desc: '外层快慢权重插值包裹，每 k 步将慢权重向快权重插值并同步重置。',
      desc_en: 'Wrap the inner optimizer with Lookahead slow-weight interpolation every k steps.',
    },
    {
      key: 'lookahead_k', type: 'number', defaultValue: 5, min: 1, max: 100, step: 1,
      label: 'Lookahead 同步步数 (k)', label_en: 'Lookahead k',
      desc: '每运行多少次内层更新后执行一次慢权重插值同步。',
      desc_en: 'Fast steps between Lookahead slow-weight synchronizations.',
      visibleWhen: LOOKAHEAD_ACTIVE,
    },
    {
      key: 'lookahead_alpha', type: 'number', defaultValue: 0.5, min: 0.01, max: 1, step: 0.05,
      label: 'Lookahead 插值步长 (alpha)', label_en: 'Lookahead alpha',
      desc: '慢权重向快权重移动的比例（0~1）。',
      desc_en: 'Interpolation step size toward fast weights.',
      visibleWhen: LOOKAHEAD_ACTIVE,
    },
    {
      key: 'automagic_parameter_swapping_enabled', type: 'boolean', defaultValue: false,
      label: 'Automagic++ 参数轮换冻结', label_en: 'Automagic++ param swapping',
      desc: '仅 Automagic++ 优化器生效：定期轮换可训练参数子集以大幅降低优化器状态显存。开启后会强制 post_step 梯度释放。',
      desc_en: 'Automagic++ only: rotate the active trainable parameter subset periodically to lower optimizer state VRAM.',
      visibleWhen: optimizerIs('Automagic++'),
    },
    {
      key: 'automagic_parameter_swapping_factor', type: 'number', defaultValue: 0.1, min: 0.01, max: 1, step: 0.05,
      label: '每轮保留可训练比例', label_en: 'Trainable swap factor',
      desc: '每次轮换保持可训练的参数量占比（0.1 ≈ 10%）。',
      desc_en: 'Fraction of parameters kept trainable during each rotation.',
      visibleWhen: all(optimizerIs('Automagic++'), AUTOMAGIC_SWAP_ACTIVE),
    },
    {
      key: 'automagic_parameter_swapping_interval', type: 'number', defaultValue: 1, min: 1, max: 1000, step: 1,
      label: '参数轮换间隔步数', label_en: 'Param swap interval',
      desc: '每隔多少步轮换一次活跃参数。', desc_en: 'Steps between parameter rotations.',
      visibleWhen: all(optimizerIs('Automagic++'), AUTOMAGIC_SWAP_ACTIVE),
    },
    {
      key: 'lr_rollback_min_epochs', type: 'number', defaultValue: 2, min: 1, max: 100, step: 1,
      label: 'LR 回滚最少训练 Epoch', label_en: 'LR rollback min epochs',
      desc: '启用自适应 LR 回滚前至少完成的 Epoch 数。',
      desc_en: 'Minimum epochs before LR rollback can trigger.',
      visibleWhen: when('performance_expert_mode', true),
    },
    {
      key: 'lr_rollback_max_snapshot_bytes', type: 'number', defaultValue: 2147483648, min: 0, step: 268435456,
      label: 'LR 回滚快照内存上限 (Bytes)', label_en: 'LR rollback max snapshot bytes',
      desc: 'LR 回滚机制在内存中保留状态快照的最大字节数（默认 2 GiB）。',
      desc_en: 'Maximum memory footprint in bytes reserved for LR rollback snapshots.',
      visibleWhen: when('performance_expert_mode', true),
    },
  ]);

  // 2. EMA Warmup Mode near existing ema fields
  if (existingKeys.has('ema_enabled') || existingKeys.has('ema_decay')) {
    const emaVisible = existingKeys.has('ema_enabled') ? when('ema_enabled', true) : undefined;
    appendToAnchor(['ema_decay', 'ema_enabled'], [
      {
        key: 'ema_warmup_mode', type: 'select', defaultValue: 'gamma',
        label: 'EMA 预热模式', label_en: 'EMA warmup mode',
        desc: 'gamma 使用平滑指数预热坡道；copy_through 在 warmup 窗口内直接拷贝实时权重，结束后切回固定 ema_decay。',
        desc_en: 'gamma uses progressive decay ramp; copy_through copies live weights until ema_update_after_step.',
        options: [
          { value: 'gamma', label: 'Gamma 平滑预热' },
          { value: 'copy_through', label: '窗口内直拷权重 (copy_through)' },
        ],
        visibleWhen: emaVisible,
      },
    ]);
  }

  // 3. DoRA / LoKr / LyCORIS / Activation Recompute / Block Weights extensions
  appendToAnchor(['use_dora', 'dora_init_scale', 'network_dim'], [
    {
      key: 'dora_magnitude_weight_decay', type: 'number', defaultValue: 0.0, min: 0, max: 1, step: 0.001,
      label: 'DoRA 幅度向量权重衰减', label_en: 'DoRA magnitude weight decay',
      desc: '对 DoRA 幅度向量 m 施加的 L2 惩罚强度；0 表示不约束 m 自由伸缩。',
      desc_en: 'L2 regularization penalty on the DoRA magnitude vector m.',
      visibleWhen: DORA_ACTIVE,
    },
    {
      key: 'lora_activation_recompute', type: 'boolean', defaultValue: false,
      label: 'LoRA 降维反向重算', label_en: 'LoRA activation recompute',
      desc: '反向传播时重算 LoRA down 投影以节省原生 DiT 激活显存。',
      desc_en: 'Recompute LoRA down projection during backward to save activation VRAM.',
    },
  ]);

  appendToAnchor(['lycoris_algo', 'lycoris_lokr_factor', 'network_dim'], [
    {
      key: 'lycoris_loha_use_effective', type: 'boolean', defaultValue: false,
      label: 'LoHa 启用有效卷积分解 (effective)', label_en: 'LoHa effective conv',
      desc: 'LyCORIS LoHa Conv 层启用有效结构分解。',
      desc_en: 'Enable effective decomposition for LyCORIS LoHa Conv layers.',
      visibleWhen: LOHA_ACTIVE,
    },
    {
      key: 'lokr_export_mode', type: 'select', defaultValue: 'lora_compatible',
      label: 'LoKr 导出格式', label_en: 'LoKr export mode',
      desc: 'lora_compatible 导出标准兼容权重方便 ComfyUI/A1111 加载；native 保留原生 Kronecker 键格式。',
      desc_en: 'lora_compatible fits ComfyUI/A1111 loaders; native keeps original Kronecker keys.',
      options: [
        { value: 'lora_compatible', label: 'LoRA 兼容格式 (ComfyUI/WebUI)' },
        { value: 'native', label: '原生 Kronecker 格式' },
      ],
      visibleWhen: LOKR_ACTIVE,
    },
  ]);

  if (existingKeys.has('enable_block_weights') || existingKeys.has('lulynx_block_weight_enabled')) {
    appendToAnchor(['lulynx_block_weight_enabled', 'enable_block_weights'], [
      {
        key: 'bw_preset', type: 'string', defaultValue: '',
        label: '分层权重预设名', label_en: 'Block weight preset',
        desc: 'Level 2 分块权重预设名；留空使用手填权重序列。',
        desc_en: 'Named block-weight preset; leave blank to use explicit weights.',
        visibleWhen: BW_ACTIVE,
      },
      {
        key: 'bw_te_weight', type: 'number', defaultValue: 1.0, min: 0, max: 10, step: 0.05,
        label: 'TE1 分块权重系数', label_en: 'TE1 block weight',
        desc: '分块训练时文本编码器 1 的整体学习权重缩放。', desc_en: 'Scalar multiplier for TE1 block weights.',
        visibleWhen: BW_ACTIVE,
      },
      {
        key: 'bw_te2_weight', type: 'number', defaultValue: 1.0, min: 0, max: 10, step: 0.05,
        label: 'TE2 分块权重系数', label_en: 'TE2 block weight',
        desc: '分块训练时文本编码器 2（CLIP-G 等）的整体学习权重缩放。', desc_en: 'Scalar multiplier for TE2 block weights.',
        visibleWhen: BW_ACTIVE,
      },
    ]);
  }

  // 4. Step-Expert piecewise expert LoRA + Training control (curriculum / masked loss / tqdm pause)
  const stepExpertFields = [
    {
      key: 'step_expert_enabled', type: 'boolean', defaultValue: false,
      label: '启用 Step-Expert 步长分段专家', label_en: 'Step-Expert training',
      desc: '按噪声时间步区间划分多个 LoRA 专家独立学习，减少高噪与低噪阶段梯度打架。',
      desc_en: 'Route LoRA capacity across multiple timestep-band experts to decouple coarse/detail learning.',
    },
    {
      key: 'step_expert_num_experts', type: 'number', defaultValue: 4, min: 2, max: 16, step: 1,
      label: 'Step-Expert 专家数量', label_en: 'Step-Expert count',
      desc: '时间步区间划分数（默认 4 个专家）。', desc_en: 'Number of timestep-band experts.',
      visibleWhen: STEP_EXPERT_ACTIVE,
    },
    {
      key: 'step_expert_boundaries', type: 'string', defaultValue: '',
      label: 'Step-Expert 分段边界（逗号分隔）', label_en: 'Step-Expert boundaries',
      desc: '自定义时间步切分边界，例如 0.25,0.5,0.75；留空按专家数均分。',
      desc_en: 'Optional comma-separated boundaries in [0,1], e.g. 0.25,0.5,0.75; blank divides evenly.',
      visibleWhen: STEP_EXPERT_ACTIVE,
    },
  ];
  if (!appendToAnchor(['network_dim', 'lora_type'], stepExpertFields)) {
    appendToSectionId(['training-settings', 'advanced-settings'], stepExpertFields);
  }

  appendToAnchor(['gradient_checkpointing', 'max_train_steps'], [
    {
      key: 'curriculum_learning_enabled', type: 'boolean', defaultValue: false,
      label: '启用课程学习难度递进', label_en: 'Curriculum learning',
      desc: '在自适应能力模块中开启样本难度递进调度。',
      desc_en: 'Enable progressive difficulty curriculum inside adaptive training.',
    },
    {
      key: 'strict_masked_loss', type: 'boolean', defaultValue: false,
      label: '严格遮罩损失模式', label_en: 'Strict masked loss',
      desc: '存在遮罩图时严格仅在有效遮罩像素上归一化损失，避免背景零权重稀释均值。',
      desc_en: 'Strictly normalize loss over active mask pixels rather than the full image.',
    },
    {
      key: 'tqdm_pausable_enabled', type: 'boolean', defaultValue: false,
      label: '启用文件信号安全暂停', label_en: 'File-based pausable loop',
      desc: '允许在工作目录创建暂停信号文件时优雅挂起当前训练步而不丢失状态。',
      desc_en: 'Pause cleanly between steps when the pause sentinel file exists.',
    },
    {
      key: 'tqdm_pause_file', type: 'string', defaultValue: '.pause',
      label: '暂停信号文件路径', label_en: 'Pause sentinel file',
      desc: '触发训练暂停的标记文件名（默认 .pause）。', desc_en: 'Sentinel file path to pause training.',
      visibleWhen: PAUSABLE_ACTIVE,
    },
  ]);

  // 5. Save & Export settings (retention, streaming write, export codec, LBW merge)
  const saveExportFields = [
    {
      key: 'checkpoint_keep_last', type: 'number', defaultValue: 0, min: 0, max: 100, step: 1,
      label: '仅保留最近 N 份检查点', label_en: 'Keep last N checkpoints',
      desc: '自动清理更早的轮次保存；0 表示保留全部。',
      desc_en: 'Retain only the most recent N checkpoints; 0 keeps all.',
    },
    {
      key: 'adapter_export_format', type: 'select', defaultValue: 'safetensors',
      label: '适配器导出封装格式', label_en: 'Adapter export format',
      desc: '导出适配器权重时采用的权重容器或兼容布局（默认 safetensors）。',
      desc_en: 'Container/layout format used when saving trained adapters.',
      options: [
        { value: 'safetensors', label: 'Safetensors（标准）' },
        { value: 'diffusers', label: 'Diffusers 兼容格式' },
        { value: 'comfy', label: 'ComfyUI 兼容格式' },
      ],
    },
    {
      key: 'lulynx_streaming_safetensors_save', type: 'boolean', defaultValue: false,
      label: '流式写入 Safetensors（省内存）', label_en: 'Streaming safetensors save',
      desc: '逐张量预计算文件头流式落盘，保存大模型时仅多占约单张量主机内存而非整份拷贝。',
      desc_en: 'Stream tensors one by one from a precomputed header to avoid doubling host RAM on save.',
    },
    {
      key: 'merge_block_weights', type: 'string', defaultValue: '',
      label: '导出分层融合权重 (LBW)', label_en: 'Merge block weights (LBW)',
      desc: '可选逗号分隔的各层融合倍率（如 1,0.5,...,1）；留空则按 1.0 均匀融合。',
      desc_en: 'Comma-separated per-block merge weights; leave blank for uniform 1.0.',
      visibleWhen: when('performance_expert_mode', true),
    },
    {
      key: 'merge_block_weights_type', type: 'select', defaultValue: 'weighted_sum',
      label: '分层融合算法类型', label_en: 'LBW merge algorithm',
      desc: '分层融合计算方式；需配合上方 LBW 权重串使用。',
      desc_en: 'Algorithm used when applying block merge weights.',
      options: [
        { value: 'weighted_sum', label: 'Weighted Sum（加权求和）' },
        { value: 'sdxl', label: 'SDXL 预设布局' },
        { value: 'sd', label: 'SD 预设布局' },
      ],
      visibleWhen: when('performance_expert_mode', true),
    },
  ];
  if (!appendToAnchor(['save_every_n_epochs', 'output_name'], saveExportFields)) {
    if (!appendToSectionId('save-settings', saveExportFields)) {
      addSection({
        id: 'export-enhancements', tab: 'model', title: '保存与导出增强',
        description: '检查点保留数量、低内存流式落盘与分层融合导出设置。',
        fields: saveExportFields,
      });
    }
  }

  return ctx.finalize();
});
