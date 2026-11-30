// SPDX-License-Identifier: LicenseRef-PolyFormNoncommercial-1.0.0
import { all, when, oneOf } from '../schemaCommon.js';
import { createSectionDecorator, createSectionAppendContext } from './enhancementHelpers.js';

const NON_DIFFUSION_TYPES = new Set(['yolo', 'aesthetic-scorer', 'pixel-head']);
const EMBED_ANCHOR_TYPES = new Set(['anima-lora', 'newbie-lora', 'sd3-lora', 'sd-lora', 'sdxl-lora']);

const CAPTION_LLM_ACTIVE = when('caption_llm_calibration_enabled', true);
const ASSISTANT_LORA_ACTIVE = when('assistant_lora_enabled', true);
const SEMANTIC_TUNER_ACTIVE = when('semantic_tuner_enabled', true);
const LIKENESS_ACTIVE = when('likeness_scoring_enabled', true);
const LOOK_FILTER_ACTIVE = when('look_filter_enabled', true);
const LUT_CALIB_ACTIVE = when('timestep_lut_calibration_enabled', true);
const QUANTILE_EVAL_ACTIVE = when('timestep_quantile_eval_enabled', true);
const FIXED_VAL_ACTIVE = when('use_fixed_validation_prompts', true);
const FORGET_PROBE_ACTIVE = when('preview_forgetting_probe_enabled', true);
const MICRO_VAE_ACTIVE = when('micro_vae_preview', true);
const POSE_METRIC_ACTIVE = when('lulynx_pose_metric_enabled', true);
const RES_JITTER_ACTIVE = when('resolution_jitter_enabled', true);

const TIMESTEP_BIMODAL_ACTIVE = (c) => ['bimodal', 'curriculum'].includes(String(c.timestep_sampling_mode || c.timestep_sampling || '').toLowerCase());
TIMESTEP_BIMODAL_ACTIVE.deps = new Set(['timestep_sampling_mode', 'timestep_sampling']);
const TIMESTEP_CURRICULUM_ACTIVE = (c) => String(c.timestep_sampling_mode || c.timestep_sampling || '').toLowerCase() === 'curriculum';
TIMESTEP_CURRICULUM_ACTIVE.deps = new Set(['timestep_sampling_mode', 'timestep_sampling']);

export const withDatasetSamplingEnhancements = createSectionDecorator((sections, typeId) => {
  if (NON_DIFFUSION_TYPES.has(typeId)) return sections;
  const ctx = createSectionAppendContext(sections);
  const { existingKeys, appendToAnchor, appendToSectionId, addSection } = ctx;

  // 1. Dynamic Resolution / Token Budget / Token Warmup / Subset Batch / Tag Swap / Look Filter
  appendToAnchor(['train_data_dir', 'enable_bucket'], [
    {
      key: 'staged_resolution_steps', type: 'string', defaultValue: '',
      label: '分阶段分辨率切换步数', label_en: 'Staged resolution steps',
      desc: '逗号分隔的切换步数（如 500,1000），配合下方分辨率列表实现从低到高渐进分辨率训练。',
      desc_en: 'Comma-separated step thresholds (e.g. 500,1000) to step up training resolution.',
    },
    {
      key: 'staged_resolution_values', type: 'string', defaultValue: '',
      label: '分阶段目标分辨率序列', label_en: 'Staged resolution values',
      desc: '逗号分隔的分辨率序列（如 512,768,1024），与切换步数对应。',
      desc_en: 'Comma-separated target resolutions (e.g. 512,768,1024).',
      visibleWhen: (c) => Boolean(String(c.staged_resolution_steps || '').trim()),
    },
    {
      key: 'staged_resolution_stage_batch_sizes', type: 'string', defaultValue: '',
      label: '分阶段 Batch Size 映射', label_en: 'Staged batch sizes',
      desc: '可选格式 "512:2,768:1,1024:1"；留空则沿用全局 batch size。',
      desc_en: 'Optional resolution-to-batch map like "512:2,768:1"; blank inherits global batch size.',
      visibleWhen: (c) => Boolean(String(c.staged_resolution_steps || '').trim()),
    },
    {
      key: 'resolution_jitter_enabled', type: 'boolean', defaultValue: false,
      label: '启用 Epoch 级分辨率抖动', label_en: 'Epoch resolution jitter',
      desc: '每个 Epoch 从显式分辨率桶集合中微调目标分辨率，增强多尺度鲁棒性。',
      desc_en: 'Per-epoch resolution jitter over an explicit bucket list.',
    },
    {
      key: 'resolution_jitter_buckets', type: 'string', defaultValue: '',
      label: '分辨率抖动候选列表', label_en: 'Resolution jitter buckets',
      desc: '逗号分隔的可用分辨率/宽高候选集合；开启分辨率抖动后生效。',
      desc_en: 'Comma-separated candidate resolutions for per-epoch jitter.',
      visibleWhen: RES_JITTER_ACTIVE,
    },
    {
      key: 'subset_batch_sizes', type: 'string', defaultValue: '',
      label: '子集物理 Batch Size 覆盖', label_en: 'Per-subset batch sizes',
      desc: '可选按子文件夹/subset_id 单独指定物理 batch size（JSON 或键值对格式）。',
      desc_en: 'Optional physical batch size overrides keyed by dataset subset ID.',
      visibleWhen: when('performance_expert_mode', true),
    },
    {
      key: 'token_budget_target_tokens', type: 'number', defaultValue: 0, min: 0, step: 512,
      label: '动态 Batch Token 预算上限', label_en: 'Token budget target',
      desc: 'D6 级运行时 Token 预算控制（不会截断文本标签）；大于 0 时按目标 Token 数动态装配微批。',
      desc_en: 'Target total tokens per batch (0 disables budget-based batching). Never truncates captions.',
    },
    {
      key: 'token_budget_min_tokens', type: 'number', defaultValue: 0, min: 0, step: 256,
      label: '动态预算最小 Token 下限', label_en: 'Token budget min tokens',
      desc: '预算升温起始阶段的最小 Token 数下限。', desc_en: 'Minimum token budget floor during warmup.',
      visibleWhen: (c) => Number(c.token_budget_target_tokens) > 0,
    },
    {
      key: 'token_budget_warmup_steps', type: 'number', defaultValue: 0, min: 0, step: 50,
      label: 'Token 预算升温步数', label_en: 'Token budget warmup steps',
      desc: '从 min_tokens 平滑升至 target_tokens 的步数。', desc_en: 'Steps to ramp token budget.',
      visibleWhen: (c) => Number(c.token_budget_target_tokens) > 0,
    },
    {
      key: 'token_budget_step_unit', type: 'select', defaultValue: 'optimizer_step',
      label: 'Token 预算计数单位', label_en: 'Token budget step unit',
      desc: '按优化器更新步或原始前向步计算预算升温进度。', desc_en: 'Step clock used for token budget warmup.',
      options: [
        { value: 'optimizer_step', label: '优化器步 (optimizer_step)' },
        { value: 'global_step', label: '全局步 (global_step)' },
      ],
      visibleWhen: (c) => Number(c.token_budget_target_tokens) > 0,
    },
  ]);

  // Caption token warmup & tag swap rate
  appendToAnchor(['caption_dropout_rate', 'shuffle_caption', 'train_data_dir'], [
    {
      key: 'tag_swap_rate', type: 'number', defaultValue: 0.0, min: 0, max: 1, step: 0.05,
      label: 'Tag 局部交换概率', label_en: 'Tag swap rate',
      desc: '文本增强时随机微调/互换相邻标签顺序的比例（0 为关闭）。',
      desc_en: 'Probability of swapping tags during caption augmentation.',
    },
    {
      key: 'token_warmup_steps', type: 'number', defaultValue: 0, min: 0, step: 50,
      label: '可见 Token 渐进预热步数', label_en: 'Caption token warmup steps',
      desc: '大于 0 时随训练逐步开放更长的文本词数；0 表示一开始开放全长。',
      desc_en: 'Gradually ramp max caption tokens kept from token_warmup_min to max over N steps.',
    },
    {
      key: 'token_warmup_min', type: 'number', defaultValue: 0, min: 0, step: 1,
      label: 'Token 预热起始词数', label_en: 'Token warmup min',
      desc: '预热第 0 步最少保留的词数量。', desc_en: 'Initial token count at step 0.',
      visibleWhen: (c) => Number(c.token_warmup_steps) > 0,
    },
    {
      key: 'token_warmup_max', type: 'number', defaultValue: 0, min: 0, step: 1,
      label: 'Token 预热结束词数', label_en: 'Token warmup max',
      desc: '预热完成时开放到的最大词数量。', desc_en: 'Target token count when warmup finishes.',
      visibleWhen: (c) => Number(c.token_warmup_steps) > 0,
    },
  ]);

  // Look filter (idempotent: add enabled toggle if UI lacks it, then attach action & key)
  if (!existingKeys.has('look_filter_enabled')) {
    appendToAnchor(['train_data_dir'], [
      {
        key: 'look_filter_enabled', type: 'boolean', defaultValue: false,
        label: '启用数据集视觉聚簇离群扫描', label_en: 'Look-filter outlier scan',
        desc: '利用视觉特征检测并标记数据集中的画风/语义离群图；训练准备期仅生成报告不会自动删文件。',
        desc_en: 'Scan dataset embeddings to flag outlier samples (non-destructive during training prep).',
      },
    ]);
  }
  appendToAnchor(['look_filter_enabled', 'train_data_dir'], [
    {
      key: 'look_filter_action', type: 'select', defaultValue: 'plan',
      label: '离群图处理动作', label_en: 'Look-filter action',
      desc: 'plan 仅输出离群报告，不会在训练准备阶段移动或删除任何文件。',
      desc_en: 'Report-only plan mode or post-scan action policy.',
      options: [
        { value: 'plan', label: '仅输出扫描计划/报告 (plan)' },
        { value: 'quarantine', label: '标记隔离列表' },
      ],
      visibleWhen: LOOK_FILTER_ACTIVE,
    },
    {
      key: 'look_filter_cluster_key', type: 'string', defaultValue: 'look_filter',
      label: '离群聚类标签键名', label_en: 'Look-filter cluster key',
      desc: '数据集清单中写入视觉聚类结果使用的字段名。', desc_en: 'Cluster metadata key for look-filter.',
      visibleWhen: LOOK_FILTER_ACTIVE,
    },
  ]);

  // ControlNet / EasyControl optional fields only on controlnet / edit routes
  if (typeId?.includes('controlnet') || typeId?.includes('edit')) {
    appendToAnchor(['conditioning_data_dir', 'train_data_dir'], [
      {
        key: 'control_image_dir', type: 'folder', pickerType: 'folder', defaultValue: '',
        label: '附加控制条件图目录 (EasyControl)', label_en: 'Control image directory',
        desc: '为兼容 EasyControl/条件控制数据集指定的条件图目录；普通 ControlNet 可沿用默认条件路径。',
        desc_en: 'Conditioning image directory for EasyControl-style paired routes.',
      },
      {
        key: 'control_suffix', type: 'string', defaultValue: '',
        label: '控制图文件名后缀匹配', label_en: 'Control filename suffix',
        desc: '若与主图混放或成对命名，填条件图文件后缀（如 _depth / _canny）。',
        desc_en: 'Filename suffix matching paired control images.',
      },
    ]);
  }

  // 2. Timestep Sampling Bimodal / Curriculum / LUT Calibration / FasterDiT / Spectral Noise
  appendToAnchor(['timestep_sampling_mode', 'timestep_sampling', 'noise_offset'], [
    {
      key: 'timestep_bimodal_low_center', type: 'number', defaultValue: 150.0, min: 0, max: 1000, step: 10,
      label: '双峰采样低噪峰中心 (细节)', label_en: 'Bimodal low-sigma center',
      desc: '细粒度纹理/细节端分布峰值（0~1000 尺度；timestep_sampling=bimodal/curriculum 时生效）。',
      desc_en: 'Center timestep of the low-noise detail lobe.',
      visibleWhen: TIMESTEP_BIMODAL_ACTIVE,
    },
    {
      key: 'timestep_bimodal_low_spread', type: 'number', defaultValue: 100.0, min: 1, max: 500, step: 5,
      label: '双峰低噪峰标准差', label_en: 'Bimodal low spread',
      desc: '细节峰宽度。', desc_en: 'Spread (std) of the low-noise detail lobe.',
      visibleWhen: TIMESTEP_BIMODAL_ACTIVE,
    },
    {
      key: 'timestep_bimodal_high_center', type: 'number', defaultValue: 750.0, min: 0, max: 1000, step: 10,
      label: '双峰采样高噪峰中心 (结构)', label_en: 'Bimodal high-sigma center',
      desc: '大构图/结构端分布峰值（0~1000 尺度）。', desc_en: 'Center timestep of the high-noise structure lobe.',
      visibleWhen: TIMESTEP_BIMODAL_ACTIVE,
    },
    {
      key: 'timestep_bimodal_high_spread', type: 'number', defaultValue: 200.0, min: 1, max: 500, step: 5,
      label: '双峰高噪峰标准差', label_en: 'Bimodal high spread',
      desc: '结构峰宽度。', desc_en: 'Spread (std) of the high-noise structure lobe.',
      visibleWhen: TIMESTEP_BIMODAL_ACTIVE,
    },
    {
      key: 'timestep_bimodal_low_weight', type: 'number', defaultValue: 0.5, min: 0, max: 1, step: 0.05,
      label: '双峰低噪细节比重', label_en: 'Bimodal low-lobe weight',
      desc: '细节峰采样概率占比 [0,1]。', desc_en: 'Mass fraction assigned to the detail lobe.',
      visibleWhen: TIMESTEP_BIMODAL_ACTIVE,
    },
    {
      key: 'timestep_bimodal_segments', type: 'number', defaultValue: 24, min: 4, max: 128, step: 2,
      label: '双峰分桶离散精度', label_en: 'Bimodal discrete segments',
      desc: '越大越接近连续双峰分布。', desc_en: 'Number of discrete bins approximating the bimodal PDF.',
      visibleWhen: TIMESTEP_BIMODAL_ACTIVE,
    },
    {
      key: 'timestep_curriculum_low_weight_start', type: 'number', defaultValue: 0.2, min: 0, max: 1, step: 0.05,
      label: '课程起始低噪比重 (先结构)', label_en: 'Curriculum low-weight start',
      desc: '训练初始阶段细节峰占比，默认先结构后细节（0.2 -> 0.8）。',
      desc_en: 'Starting detail-lobe weight at step 0.',
      visibleWhen: TIMESTEP_CURRICULUM_ACTIVE,
    },
    {
      key: 'timestep_curriculum_low_weight_end', type: 'number', defaultValue: 0.8, min: 0, max: 1, step: 0.05,
      label: '课程结束低噪比重 (后细节)', label_en: 'Curriculum low-weight end',
      desc: '训练末期细节峰占比。', desc_en: 'Ending detail-lobe weight.',
      visibleWhen: TIMESTEP_CURRICULUM_ACTIVE,
    },
    {
      key: 'timestep_curriculum_buckets', type: 'number', defaultValue: 20, min: 4, max: 100, step: 2,
      label: '课程进度分位数桶数', label_en: 'Curriculum quantile buckets',
      desc: '进度离散分桶数，避免每步重算 CDF。', desc_en: 'Quantile buckets along training progress.',
      visibleWhen: TIMESTEP_CURRICULUM_ACTIVE,
    },
    {
      key: 'timestep_lut_calibration_enabled', type: 'boolean', defaultValue: false,
      label: '启用时间步 LUT 自动校准', label_en: 'Timestep LUT calibration',
      desc: '训练过程中采集分桶时间步损失分布并校准推荐权重表。',
      desc_en: 'Collect per-bin loss statistics and calibrate a timestep weighting LUT.',
    },
    {
      key: 'timestep_lut_calibration_bins', type: 'number', defaultValue: 32, min: 4, max: 256, step: 4,
      label: 'LUT 校准分桶数', label_en: 'LUT calibration bins',
      desc: '时间步统计直方图划分数量。', desc_en: 'Histogram bins used during LUT calibration.',
      visibleWhen: LUT_CALIB_ACTIVE,
    },
    {
      key: 'timestep_lut_calibration_index', type: 'select', defaultValue: 'noise_first',
      label: 'LUT 索引约定方向', label_en: 'LUT index convention',
      desc: '噪声优先级索引方向。', desc_en: 'Indexing order for calibrated timestep LUT.',
      options: [
        { value: 'noise_first', label: 'Noise-First（噪声端优先）' },
        { value: 'clean_first', label: 'Clean-First（清晰端优先）' },
      ],
      visibleWhen: LUT_CALIB_ACTIVE,
    },
    {
      key: 'timestep_lut_calibration_export_path', type: 'file', pickerType: 'text-file', defaultValue: '',
      label: 'LUT 校准导出路径', label_en: 'LUT calibration export path',
      desc: '留空写回输出目录默认文件；可手动指定导出 JSON 路径。',
      desc_en: 'Optional output JSON path for the calibrated LUT.',
      visibleWhen: LUT_CALIB_ACTIVE,
    },
    {
      key: 'spectral_noise_blend', type: 'number', defaultValue: 0.0, min: 0, max: 1, step: 0.05,
      label: '频谱混合噪声比例', label_en: 'Spectral noise blend',
      desc: '向高斯噪声掺入空间平滑低频噪点的比例（0 为关闭）；可缓解大面积色块或纯色偏移。',
      desc_en: 'Blend fraction of spatially smoothed spectral noise into input noise.',
    },
    {
      key: 'spectral_noise_sigma', type: 'number', defaultValue: 4.0, min: 0.1, max: 32, step: 0.5,
      label: '频谱噪声空间平滑半径', label_en: 'Spectral noise sigma',
      desc: '低频频谱噪声的高斯核标准差。', desc_en: 'Spatial smoothing sigma for spectral noise.',
      visibleWhen: (c) => Number(c.spectral_noise_blend) > 0,
    },
  ]);

  if (existingKeys.has('faster_dit_snr_enabled')) {
    appendToAnchor(['faster_dit_snr_enabled'], [
      {
        key: 'faster_dit_snr_mode', type: 'select', defaultValue: 'sqrt',
        label: 'FasterDiT SNR 权重模式', label_en: 'FasterDiT SNR mode',
        desc: '低信噪比区间的时间步重加权函数形态。', desc_en: 'Weighting mode for FasterDiT SNR scheduling.',
        options: [
          { value: 'sqrt', label: 'Square Root (sqrt)' },
          { value: 'linear', label: '线性 (linear)' },
        ],
        visibleWhen: when('faster_dit_snr_enabled', true),
      },
      {
        key: 'faster_dit_snr_gamma', type: 'number', defaultValue: 5.0, min: 0.1, max: 20, step: 0.5,
        label: 'FasterDiT SNR Gamma', label_en: 'FasterDiT SNR gamma',
        desc: '控制 SNR 截断曲线平滑度。', desc_en: 'Gamma parameter for FasterDiT SNR cutoff.',
        visibleWhen: when('faster_dit_snr_enabled', true),
      },
      {
        key: 'faster_dit_snr_low_snr_weight', type: 'number', defaultValue: 1.5, min: 0.1, max: 5, step: 0.1,
        label: 'FasterDiT 低 SNR 加权倍率', label_en: 'FasterDiT low-SNR weight',
        desc: '放大高噪构图区域的学习倍率。', desc_en: 'Multiplier on low-SNR composition steps.',
        visibleWhen: when('faster_dit_snr_enabled', true),
      },
    ]);
  }

  // Weight composer / spatial weighting toggles
  appendToSectionId('weight-composer', [
    {
      key: 'caption_token_weighting_enabled', type: 'boolean', defaultValue: false,
      label: '启用 Caption 词元差异加权', label_en: 'Caption token weighting',
      desc: '按词元重要性/触发词动态调节文本条件与损失权重。', desc_en: 'Enable token-level caption weighting.',
    },
    {
      key: 'frequency_weighting_enabled', type: 'boolean', defaultValue: false,
      label: '启用频域损失加权', label_en: 'Frequency loss weighting',
      desc: '按频带能量均衡高频细节与低频结构损失权重。', desc_en: 'Enable frequency-band loss weighting.',
    },
    {
      key: 'module_weighting_enabled', type: 'boolean', defaultValue: false,
      label: '启用模块化子网加权', label_en: 'Module-level weighting',
      desc: '允许联合策略按适配器模块类别动态缩放更新强度。', desc_en: 'Enable module-level update weighting.',
    },
    {
      key: 'region_concept_weighting_enabled', type: 'boolean', defaultValue: false,
      label: '启用区域概念对齐加权', label_en: 'Region concept weighting',
      desc: '结合语义遮罩与触发概念分配空间损失权重。', desc_en: 'Enable region-concept spatial loss weighting.',
    },
  ]);

  const semanticRegionFields = [
    {
      key: 'semantic_segmentation_cache_root', type: 'folder', pickerType: 'folder', defaultValue: '.runs/semantic_masks',
      label: '语义遮罩缓存目录', label_en: 'Semantic mask cache dir',
      desc: '语义区域分割遮罩文件的磁盘缓存路径。', desc_en: 'Directory storing precomputed semantic region masks.',
      visibleWhen: when('performance_expert_mode', true),
    },
    {
      key: 'semantic_region_edge_smoothing', type: 'number', defaultValue: 0.0, min: 0, max: 32, step: 0.5,
      label: '语义边界羽化半径', label_en: 'Semantic edge smoothing',
      desc: '对区域遮罩边缘做高斯羽化平滑，避免权重跳变产生接缝。', desc_en: 'Edge feathering sigma for region masks.',
      visibleWhen: when('performance_expert_mode', true),
    },
    {
      key: 'semantic_region_confidence_decay', type: 'number', defaultValue: 0.0, min: 0, max: 1, step: 0.05,
      label: '低置信区域权重衰减', label_en: 'Region confidence decay',
      desc: '分割置信度较低时的权重衰减速率。', desc_en: 'Weight decay applied to low-confidence segmentation regions.',
      visibleWhen: when('performance_expert_mode', true),
    },
    {
      key: 'semantic_region_confidence_floor', type: 'number', defaultValue: 0.0, min: 0, max: 1, step: 0.05,
      label: '区域最低置信阈值', label_en: 'Region confidence floor',
      desc: '低于该置信度的像素不再享受额外强化权重。', desc_en: 'Minimum mask confidence required for boosting.',
      visibleWhen: when('performance_expert_mode', true),
    },
  ];
  if (!appendToAnchor(['semantic_region_weighting_enabled'], semanticRegionFields)) {
    appendToSectionId('region-focus', semanticRegionFields);
  }

  // 3. Dedicated Auxiliary Sections: Caption LLM, Assistant LoRA, Semantic Base-Tuner, Likeness
  addSection({
    id: 'auxiliary-models-enhancements',
    tab: 'advanced',
    title: '辅助打标、伴随权重与视觉评分模型',
    description: '默认全部关闭；仅当开启对应总开关时才会加载 LLM 校准、只读伴随 LoRA、Semantic Base-Tuner 或人脸/画风评分器。',
    fields: [
      {
        key: 'caption_llm_calibration_enabled', type: 'boolean', defaultValue: false,
        label: '启用训练期 LLM 标注校准', label_en: 'LLM caption calibration',
        desc: '训练前调用本地 vLLM / OpenAI 兼容接口校验并补齐标签-描述一致性。',
        desc_en: 'Run LLM caption consistency verification / auto-fix before training.',
      },
      {
        key: 'caption_llm_provider', type: 'select', defaultValue: 'openai',
        label: 'LLM 服务提供方', label_en: 'Caption LLM provider',
        options: [
          { value: 'openai', label: 'OpenAI / 兼容接口' },
          { value: 'local', label: '本地推理服务 (vLLM / Ollama / LMStudio)' },
        ],
        visibleWhen: CAPTION_LLM_ACTIVE,
      },
      {
        key: 'caption_llm_mode', type: 'select', defaultValue: 'consistency_check',
        label: '校准模式', label_en: 'Caption LLM mode',
        options: [
          { value: 'consistency_check', label: '一致性核验与冲突报告' },
          { value: 'rewrite', label: '自动改写润色' },
          { value: 'enrich', label: '补充缺失细节描述' },
        ],
        visibleWhen: CAPTION_LLM_ACTIVE,
      },
      {
        key: 'caption_llm_local_backend', type: 'select', defaultValue: 'vllm',
        label: '本地服务后端类型', label_en: 'Local LLM backend',
        options: [
          { value: 'vllm', label: 'vLLM' },
          { value: 'ollama', label: 'Ollama' },
          { value: 'openai_compat', label: 'OpenAI 兼容本地端口' },
        ],
        visibleWhen: all(CAPTION_LLM_ACTIVE, when('caption_llm_provider', 'local')),
      },
      {
        key: 'caption_llm_local_api_base', type: 'string', defaultValue: 'http://localhost:8000',
        label: '本地 LLM API 地址', label_en: 'Local LLM API base',
        visibleWhen: all(CAPTION_LLM_ACTIVE, when('caption_llm_provider', 'local')),
      },
      {
        key: 'caption_llm_api_key', type: 'string', defaultValue: '',
        label: 'LLM API Key', label_en: 'Caption LLM API key',
        visibleWhen: all(CAPTION_LLM_ACTIVE, when('caption_llm_provider', 'openai')),
      },
      {
        key: 'caption_llm_batch_size', type: 'number', defaultValue: 16, min: 1, max: 128, step: 1,
        label: 'LLM 批处理并发数', label_en: 'Caption LLM batch size',
        visibleWhen: CAPTION_LLM_ACTIVE,
      },
      {
        key: 'caption_llm_fix_auto', type: 'boolean', defaultValue: false,
        label: '自动写回修复后的标注文件', label_en: 'Auto-write fixed captions',
        desc: '开启后直接覆盖写入修订后的标注；关闭则仅生成建议报告。',
        desc_en: 'Overwrite caption files when issues are fixed.',
        visibleWhen: CAPTION_LLM_ACTIVE,
      },
      {
        key: 'caption_llm_report_path', type: 'file', pickerType: 'text-file', defaultValue: '',
        label: '校准报告输出路径', label_en: 'Calibration report path',
        visibleWhen: CAPTION_LLM_ACTIVE,
      },

      {
        key: 'assistant_lora_enabled', type: 'boolean', defaultValue: false,
        label: '启用只读伴随辅助 LoRA (Assistant LoRA)', label_en: 'Frozen assistant LoRA',
        desc: '加载一个额外的冻结辅助 LoRA 叠加在底座上参与前向，但不进入优化器更新，也不会混入你的导出文件。',
        desc_en: 'Mount a frozen companion LoRA beside the base weights (excluded from optimizer & export).',
      },
      {
        key: 'assistant_lora_path', type: 'file', pickerType: 'output-model-file', defaultValue: '',
        label: '伴随 LoRA 本地权重路径', label_en: 'Assistant LoRA path',
        visibleWhen: ASSISTANT_LORA_ACTIVE,
      },
      {
        key: 'assistant_lora_id', type: 'string', defaultValue: '__lulynx_assistant__',
        label: '伴随 LoRA 仓库/标识 ID', label_en: 'Assistant LoRA repo/ID',
        visibleWhen: ASSISTANT_LORA_ACTIVE,
      },
      {
        key: 'assistant_lora_filename', type: 'string', defaultValue: '',
        label: 'Hub 权重文件名', label_en: 'Assistant Hub filename',
        visibleWhen: ASSISTANT_LORA_ACTIVE,
      },
      {
        key: 'assistant_lora_revision', type: 'string', defaultValue: '',
        label: 'Hub 固定版本 Commit', label_en: 'Assistant Hub revision',
        visibleWhen: ASSISTANT_LORA_ACTIVE,
      },
      {
        key: 'assistant_lora_cache_dir', type: 'folder', pickerType: 'folder', defaultValue: '.runs/assistant_lora_cache',
        label: '伴随权重缓存目录', label_en: 'Assistant cache dir',
        visibleWhen: ASSISTANT_LORA_ACTIVE,
      },
      {
        key: 'assistant_lora_scale', type: 'number', defaultValue: 1.0, min: -4, max: 4, step: 0.05,
        label: '伴随 LoRA 叠加倍率', label_en: 'Assistant LoRA scale',
        visibleWhen: ASSISTANT_LORA_ACTIVE,
      },

      {
        key: 'semantic_tuner_enabled', type: 'boolean', defaultValue: false,
        label: '启用 Semantic Base-Tuner 双流语义对齐', label_en: 'Semantic Base-Tuner',
        desc: '挂载 LLM + Universal Projector 双流语义编码器辅助复杂长提示词与跨风格语义对齐。',
        desc_en: 'Enable LLM + projector dual-stream semantic base tuner.',
      },
      {
        key: 'semantic_llm_path', type: 'folder', pickerType: 'folder', defaultValue: '',
        label: 'Semantic LLM 模型目录', label_en: 'Semantic LLM path',
        visibleWhen: SEMANTIC_TUNER_ACTIVE,
      },
      {
        key: 'semantic_projector_path', type: 'file', pickerType: 'model-file', defaultValue: '',
        label: 'Semantic Projector 投影权重', label_en: 'Semantic projector path',
        visibleWhen: SEMANTIC_TUNER_ACTIVE,
      },

      {
        key: 'likeness_scoring_enabled', type: 'boolean', defaultValue: false,
        label: '启用预览图角色相似度评分 (Likeness)', label_en: 'Likeness identity scoring',
        desc: '训练验证阶段自动计算生成图与参考锚点目录之间的人脸/形象相似度（ArcFace 或自训编码器）。',
        desc_en: 'Score generated preview similarity against reference anchor images.',
      },
      {
        key: 'likeness_backend', type: 'select', defaultValue: 'arcface',
        label: '相似度模型后端', label_en: 'Likeness backend',
        options: [
          { value: 'arcface', label: 'ArcFace 人脸识别' },
          { value: 'custom', label: '自定义向量模型' },
        ],
        visibleWhen: LIKENESS_ACTIVE,
      },
      {
        key: 'likeness_anchors_dir', type: 'folder', pickerType: 'folder', defaultValue: '',
        label: '参考锚点图片目录', label_en: 'Likeness anchor images dir',
        visibleWhen: LIKENESS_ACTIVE,
      },
      {
        key: 'likeness_model_path', type: 'file', pickerType: 'model-file', defaultValue: '',
        label: '自定义评分权重路径', label_en: 'Likeness model path',
        visibleWhen: LIKENESS_ACTIVE,
      },
      {
        key: 'likeness_dim', type: 'number', defaultValue: 0, min: 0, step: 64,
        label: '特征向量维度 (0=自动)', label_en: 'Likeness feature dim',
        visibleWhen: LIKENESS_ACTIVE,
      },
      {
        key: 'likeness_batch_size', type: 'number', defaultValue: 8, min: 1, max: 64, step: 1,
        label: '相似度计算批大小', label_en: 'Likeness batch size',
        visibleWhen: LIKENESS_ACTIVE,
      },
    ],
  });

  // 4. Preview, Fixed Prompts, Quantile Validation, Forgetting Probe & Micro-VAE
  const previewFields = [
    {
      key: 'micro_vae_preview', type: 'boolean', defaultValue: false,
      label: '启用 Micro-VAE 极速低显存预览解码', label_en: 'Micro-VAE preview',
      desc: '验证预览出图时使用轻量级 TAESD/TinyVAE 替代完整 VAE 解码，大幅加快出图并避免预览期爆显存。',
      desc_en: 'Decode validation previews via a lightweight tiny VAE to save VRAM and time.',
    },
    {
      key: 'micro_vae_model', type: 'string', defaultValue: 'auto',
      label: 'Micro-VAE 模型标识或路径', label_en: 'Micro-VAE model',
      desc: 'auto 根据底模家族自动选择，或填本地权重路径 / HF repo。',
      desc_en: 'auto selects a family preset, or enter a local path / repo ID.',
      visibleWhen: MICRO_VAE_ACTIVE,
    },
    {
      key: 'use_fixed_validation_prompts', type: 'boolean', defaultValue: false,
      label: '启用固定可比验证提示词套件', label_en: 'Fixed validation prompt suite',
      desc: '按分类和固定种子抽取稳定的验证提示词组用于跨轮次公平对比。',
      desc_en: 'Use deterministic sampled validation prompts for repeatable A/B checks.',
    },
    {
      key: 'fixed_prompt_category', type: 'string', defaultValue: '',
      label: '固定提示词分类过滤', label_en: 'Fixed prompt category',
      visibleWhen: FIXED_VAL_ACTIVE,
    },
    {
      key: 'fixed_prompt_count', type: 'number', defaultValue: 4, min: 1, max: 64, step: 1,
      label: '固定提示词抽取数量', label_en: 'Fixed prompt count',
      visibleWhen: FIXED_VAL_ACTIVE,
    },
    {
      key: 'fixed_prompt_seed', type: 'number', defaultValue: 0, min: 0, step: 1,
      label: '固定提示词随机种子', label_en: 'Fixed prompt seed',
      visibleWhen: FIXED_VAL_ACTIVE,
    },
    {
      key: 'validation_sample_groups', type: 'textarea', defaultValue: '',
      label: '自定义验证分组 JSON', label_en: 'Validation sample groups JSON',
      desc: '可选 JSON 数组自定义多组验证样本配置；留空保持默认。',
      desc_en: 'Optional JSON array defining custom validation sample groups.',
      visibleWhen: when('performance_expert_mode', true),
    },
    {
      key: 'timestep_quantile_eval_enabled', type: 'boolean', defaultValue: false,
      label: '启用分位时间步验证损失面板', label_en: 'Quantile timestep validation',
      desc: '固定点抽取不同噪声分位的验证损失，准确观测低噪细节与高噪构图的收敛曲线。',
      desc_en: 'Track fixed-quantile validation losses across noise levels.',
    },
    {
      key: 'timestep_quantile_eval_mode', type: 'select', defaultValue: 'fixed',
      label: '分位验证采样模式', label_en: 'Quantile eval mode',
      options: [
        { value: 'fixed', label: '固定分位点 (fixed)' },
        { value: 'stratified', label: '分层采样 (stratified)' },
      ],
      visibleWhen: QUANTILE_EVAL_ACTIVE,
    },
    {
      key: 'timestep_quantile_eval_quantiles', type: 'string', defaultValue: '0.1,0.2,0.3,0.4,0.5,0.6,0.7,0.8,0.9',
      label: '评估时间步分位列表', label_en: 'Eval quantiles (CSV)',
      desc: '逗号分隔的 (0,1) 分位点小数。', desc_en: 'Comma-separated quantiles in (0, 1).',
      visibleWhen: QUANTILE_EVAL_ACTIVE,
    },
    {
      key: 'timestep_quantile_eval_max_samples', type: 'number', defaultValue: 64, min: 4, max: 2048, step: 4,
      label: '每次分位评估最多样本数', label_en: 'Quantile eval max samples',
      visibleWhen: QUANTILE_EVAL_ACTIVE,
    },
    {
      key: 'preview_forgetting_probe_enabled', type: 'boolean', defaultValue: false,
      label: '启用预览图 dHash 遗忘探针', label_en: 'Preview dHash forgetting probe',
      desc: '用中性参考词对比训练前后预览图视觉哈希漂移，监测模型是否发生过拟合或概念崩坏。',
      desc_en: 'Track preview visual dHash drift on neutral prompts to spot catastrophic forgetting.',
    },
    {
      key: 'preview_forgetting_probe_warmup_steps', type: 'number', defaultValue: 0, min: 0, step: 50,
      label: 'dHash 探针起始步数', label_en: 'Forgetting probe warmup steps',
      visibleWhen: FORGET_PROBE_ACTIVE,
    },
    {
      key: 'preview_forgetting_probe_neutral_slots', type: 'string', defaultValue: '',
      label: '中性参考词槽位列表', label_en: 'Neutral prompt slots',
      visibleWhen: FORGET_PROBE_ACTIVE,
    },
  ];
  if (!appendToSectionId(['validation-settings', 'preview-settings'], previewFields)) {
    appendToAnchor(['sample_prompts'], previewFields);
  }

  // 5. Pose & Depth Anchors / Pose ONNX Metric on shared anchor-capable families
  if (EMBED_ANCHOR_TYPES.has(typeId)) {
    const poseDepthFields = [
      {
        key: 'lulynx_pose_metric_enabled', type: 'boolean', defaultValue: false,
        label: '启用 ViTPose 姿态关键点指标评测 (ONNX)', label_en: 'Pose ONNX metric (eval-only)',
        desc: '纯前向指标观测，无梯度回传；定期对验证图解码并检测人体姿态置信度。',
        desc_en: 'Eval-only ViTPose ONNX keypoint confidence monitor.',
      },
      {
        key: 'lulynx_pose_metric_onnx_path', type: 'file', pickerType: 'model-file', defaultValue: '',
        label: '姿态指标 ONNX 模型路径', label_en: 'Pose ONNX path',
        visibleWhen: POSE_METRIC_ACTIVE,
      },
      {
        key: 'lulynx_pose_metric_interval', type: 'number', defaultValue: 100, min: 10, max: 10000, step: 10,
        label: '姿态指标评测间隔步数', label_en: 'Pose metric interval',
        visibleWhen: POSE_METRIC_ACTIVE,
      },
      {
        key: 'lulynx_pose_metric_min_confidence', type: 'number', defaultValue: 0.3, min: 0, max: 1, step: 0.05,
        label: '姿态关键点最低置信度', label_en: 'Pose min confidence',
        visibleWhen: POSE_METRIC_ACTIVE,
      },
      {
        key: 'lulynx_pose_anchor_model_id', type: 'string', defaultValue: 'usyd-community/vitpose-base-simple',
        label: '姿态感知锚点模型 ID', label_en: 'Pose anchor model ID',
        desc: '仅当上面感知锚选择了 pose 损失时使用，适合居中单人构图。',
        desc_en: 'Frozen ViTPose backbone ID for pose perceptual anchor.',
        visibleWhen: when('performance_expert_mode', true),
      },
      {
        key: 'lulynx_pose_anchor_input_size', type: 'number', defaultValue: 256, min: 128, max: 1024, step: 32,
        label: '姿态锚输入高度 (3:4 Box)', label_en: 'Pose anchor input height',
        visibleWhen: when('performance_expert_mode', true),
      },
      {
        key: 'lulynx_pose_anchor_grad_checkpoint', type: 'boolean', defaultValue: true,
        label: '姿态锚梯度检查点', label_en: 'Pose anchor grad checkpoint',
        visibleWhen: when('performance_expert_mode', true),
      },
      {
        key: 'lulynx_pose_anchor_local_files_only', type: 'boolean', defaultValue: false,
        label: '姿态锚仅加载本地模型', label_en: 'Pose anchor local only',
        visibleWhen: when('performance_expert_mode', true),
      },
      {
        key: 'lulynx_depth_anchor_model_id', type: 'string', defaultValue: 'depth-anything/Depth-Anything-V2-Small-hf',
        label: '深度感知锚点模型 ID', label_en: 'Depth anchor model ID',
        desc: '仅当感知锚选择了 Depth-Anything 结构约束时使用。',
        desc_en: 'Frozen Depth-Anything V2 backbone ID for depth perceptual anchor.',
        visibleWhen: when('performance_expert_mode', true),
      },
      {
        key: 'lulynx_depth_anchor_input_size', type: 'number', defaultValue: 518, min: 128, max: 1024, step: 14,
        label: '深度锚输入尺寸', label_en: 'Depth anchor input size',
        visibleWhen: when('performance_expert_mode', true),
      },
      {
        key: 'lulynx_depth_anchor_grad_checkpoint', type: 'boolean', defaultValue: true,
        label: '深度锚梯度检查点', label_en: 'Depth anchor grad checkpoint',
        visibleWhen: when('performance_expert_mode', true),
      },
      {
        key: 'lulynx_depth_anchor_local_files_only', type: 'boolean', defaultValue: false,
        label: '深度锚仅加载本地模型', label_en: 'Depth anchor local only',
        visibleWhen: when('performance_expert_mode', true),
      },
    ];
    if (!appendToSectionId(['perceptual-anchor-loss', 'embed-anchor'], poseDepthFields)) {
      appendToSectionId(['validation-settings', 'preview-settings'], poseDepthFields);
    }
  }

  return ctx.finalize();
});
