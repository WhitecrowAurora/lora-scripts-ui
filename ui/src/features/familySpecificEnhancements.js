// SPDX-License-Identifier: LicenseRef-PolyFormNoncommercial-1.0.0
import { when } from '../schemaCommon.js';
import { createSectionDecorator, createSectionAppendContext } from './enhancementHelpers.js';

const SELF_TRANSCENDENCE_ACTIVE = when('self_transcendence_enabled', true);
const WAN_STAGE_ROUTING_ACTIVE = when('wan22_sigma_stage_routing', true);

export const withFamilySpecificEnhancements = createSectionDecorator((sections, typeId) => {
  if (!typeId) return sections;
  const ctx = createSectionAppendContext(sections);
  const { appendToAnchor, appendToSectionId, addSection } = ctx;

  // ── 1. Anima Family ──────────────────────────────────────────────────────────
  if (typeId.startsWith('anima')) {
    appendToAnchor(['t5_tokenizer_path', 'qwen3', 'pretrained_model_name_or_path'], [
      {
        key: 'anima_vocab_pack_path', type: 'file', pickerType: 'model-file', defaultValue: '',
        label: 'T5 扩展词表包路径', label_en: 'Anima T5 vocab pack path',
        desc: '冻结 T5 查询扩展词表（.safetensors + JSON 前缀）；留空使用标准底座词表。',
        desc_en: 'Frozen T5 query vocabulary pair (.safetensors + JSON prefix); empty uses stock vocab.',
      },
      {
        key: 'anima_tensorrt_engine_path', type: 'file', pickerType: 'model-file', defaultValue: '',
        label: 'Anima TensorRT 预览引擎路径', label_en: 'Anima TensorRT engine',
        desc: '可选为训练期采样预览启用预构建的 TensorRT 加速引擎。',
        desc_en: 'Optional TensorRT engine file for accelerated validation previews.',
        visibleWhen: when('performance_expert_mode', true),
      },
      {
        key: 'anima_tensorrt_manifest_path', type: 'file', pickerType: 'text-file', defaultValue: '',
        label: 'Anima TensorRT Manifest 路径', label_en: 'Anima TensorRT manifest',
        visibleWhen: when('performance_expert_mode', true),
      },
    ]);

    const animaCacheTrainFields = [
      {
        key: 'anima_cached_training', type: 'boolean', defaultValue: true,
        label: 'Anima 优先使用原生缓存路径', label_en: 'Anima cache-first path',
        desc: '使用离线缓存的隐空间/文本编码训练原生 DiT；关闭时按实时未缓存方式前向编码。',
        desc_en: 'Train Anima via pre-built latent/text caches (cache-first native path).',
      },
      {
        key: 'anima_online_cache', type: 'boolean', defaultValue: false,
        label: 'Anima 在线边训边写缺失缓存', label_en: 'Anima online cache persistence',
        desc: '遇到尚未生成缓存的侧车样本时动态编码并持久化写入缓存目录。',
        desc_en: 'Encode and persist missing Anima cache sidecars on the fly.',
      },
      {
        key: 'anima_cache_text_encoder_outputs_to_disk', type: 'boolean', defaultValue: false,
        label: 'Anima 文本编码落盘缓存', label_en: 'Anima cache TE outputs to disk',
        desc: '将 Qwen3/T5 文本编码缓存持久化到磁盘而非仅常驻内存。',
        desc_en: 'Persist Anima text encoder outputs on disk.',
      },
      {
        key: 'anima_cache_resize_max_edge', type: 'number', defaultValue: 0, min: 0, max: 4096, step: 64,
        label: 'Anima 缓存预设缩放长边上限 (0=自动)', label_en: 'Anima cache max edge',
        desc: '0 表示按 2×目标分辨率自动推导（shortest 缩放模式生效）。',
        desc_en: '0 derives 2x target edge under shortest-edge resize mode.',
      },
      {
        key: 'anima_text_token_limit', type: 'number', defaultValue: 0, min: 0, max: 8192, step: 64,
        label: 'Anima 缓存文本 Token 上限 (0=不截断)', label_en: 'Anima cache text token limit',
        desc: '构建 Anima 文本缓存时的最大 Token 截断阈值；0 不截断。',
        desc_en: 'Token truncation limit when caching Anima captions; 0 = unlimited.',
      },
      {
        key: 'anima_memory_optimizer', type: 'boolean', defaultValue: false,
        label: 'Anima Varlen 内存优化包 (FA2)', label_en: 'Anima varlen memory optimizer',
        desc: '为混合分辨率长短批启用打包 FlashAttention-2 varlen 与分块检查点。',
        desc_en: 'Packed FlashAttention-2 varlen plus block checkpointing for mixed-shape batches.',
      },
      {
        key: 'anima_sample_on_validation', type: 'boolean', defaultValue: false,
        label: '验证节点自动采样出图', label_en: 'Anima sample on validation',
        desc: '到达验证触发条件时同步按当前权重跑一次采样出图对比。',
        desc_en: 'Run Anima preview sampling alongside validation loss checkpoints.',
      },
    ];
    if (!appendToSectionId(['cache-system-settings', 'anima-advanced-settings', 'anima-params'], animaCacheTrainFields)) {
      appendToSectionId('training-settings', animaCacheTrainFields);
    }

    const selfTransFields = [
      {
        key: 'self_transcendence_enabled', type: 'boolean', defaultValue: false,
        label: '启用 Self-Transcendence 教师自超越锚定', label_en: 'Self-Transcendence teacher',
        desc: '加载独立的原生教师权重快照作为稳态指导分布，防止长训偏离原有画风与基础结构。',
        desc_en: 'Anchor Anima training against an independent frozen native teacher snapshot.',
      },
      {
        key: 'self_transcendence_weight', type: 'number', defaultValue: 0.0, min: 0, max: 10, step: 0.05,
        label: '教师锚定损失权重', label_en: 'Self-Transcendence weight',
        visibleWhen: SELF_TRANSCENDENCE_ACTIVE,
      },
      {
        key: 'self_transcendence_cutoff_step', type: 'number', defaultValue: 1, min: 1, step: 50,
        label: '教师对齐截断步数', label_en: 'Self-Transcendence cutoff step',
        desc: '在该步数后停止或切出教师自超越约束。', desc_en: 'Step after which teacher anchoring cuts off.',
        visibleWhen: SELF_TRANSCENDENCE_ACTIVE,
      },
      {
        key: 'self_transcendence_snapshot_path', type: 'file', pickerType: 'model-file', defaultValue: '',
        label: '教师权重快照路径', label_en: 'Teacher snapshot path',
        visibleWhen: SELF_TRANSCENDENCE_ACTIVE,
      },
    ];
    if (!appendToSectionId(['quality-pack-settings', 'anima-advanced-settings'], selfTransFields)) {
      appendToAnchor(['anima_cached_training'], selfTransFields);
    }
  }

  // ── 2. Newbie Family ─────────────────────────────────────────────────────────
  if (typeId.startsWith('newbie')) {
    const newbieFields = [
      {
        key: 'newbie_cfg_renorm', type: 'number', defaultValue: 1.0, min: 0, max: 5, step: 0.05,
        label: 'Newbie 预览 CFG 速度重归一化因子', label_en: 'Newbie CFG renorm',
        desc: '1.0 表示按无条件分支范数截断重新归一化避免过曝，>1/0 控制强度。',
        desc_en: 'CFG velocity renormalization factor applied in Newbie preview sampler.',
      },
      {
        key: 'newbie_cfg_offset_anchor', type: 'number', defaultValue: 1.0, min: 0, max: 5, step: 0.05,
        label: 'Newbie CFG 偏移锚定系数', label_en: 'Newbie CFG offset anchor',
        desc: '速度引导重归一前的锚点偏移比率（0.0 回退到无偏移历史行为）。',
        desc_en: 'CFG velocity offset anchor coefficient before renorm.',
      },
      {
        key: 'newbie_target_scope', type: 'select', defaultValue: 'layer0_attention',
        label: 'Newbie 目标注入层范围', label_en: 'Newbie target scope',
        desc: '仅未手动填 newbie_target_modules 时按预设作用域定位注入层。',
        desc_en: 'Preset target module scope when custom modules are left empty.',
        options: [
          { value: 'layer0_attention', label: '首层注意力 (layer0_attention)' },
          { value: 'attention', label: '全部注意力层 (attention)' },
          { value: 'all', label: '完整 DiT 层 (all)' },
        ],
      },
      {
        key: 'newbie_fixed_text_tokens', type: 'number', defaultValue: 0, min: 0, max: 2048, step: 32,
        label: 'Newbie 固定文本 Token 长度 (0=动态)', label_en: 'Newbie fixed text tokens',
        desc: '配合 CUDA Graph/Compile 固定形状用；0 表示按批次动态补齐。',
        desc_en: 'Pad/fix text sequence tokens for static-shape compile; 0 = dynamic.',
      },
      {
        key: 'newbie_fixed_visual_tokens', type: 'number', defaultValue: 0, min: 0, max: 8192, step: 64,
        label: 'Newbie 固定视觉 Token 长度 (0=动态)', label_en: 'Newbie fixed visual tokens',
        desc: '配合静态图编译锁定视觉序列长度；0 保留缓存原尺寸。',
        desc_en: 'Fix visual token sequence length for compile; 0 keeps cached size.',
      },
      {
        key: 'newbie_cached_latent_crop_size', type: 'number', defaultValue: 0, min: 0, step: 64,
        label: 'Newbie 缓存 Latent 调试裁剪边长 (0=关闭)', label_en: 'Newbie cached latent crop',
        desc: '大于 0 仅裁取左上角子区域跑快速调试。', desc_en: '0 = full cached latent; >0 crops for smoke debug.',
        visibleWhen: when('performance_expert_mode', true),
      },
      {
        key: 'newbie_cached_text_token_limit', type: 'number', defaultValue: 0, min: 0, step: 32,
        label: 'Newbie 缓存文本前缀上限 (0=关闭)', label_en: 'Newbie cached text limit',
        visibleWhen: when('performance_expert_mode', true),
      },
    ];
    if (!appendToAnchor(['newbie_target_modules', 'newbie_gemma_max_token_length'], newbieFields)) {
      appendToSectionId(['adapter-settings', 'cache-runtime-settings', 'model-settings'], newbieFields);
    }
  }

  // ── 3. MiniMax H3 Family ─────────────────────────────────────────────────────
  if (typeId.startsWith('minimax-h3')) {
    const h3Fields = [
      {
        key: 'h3_cfg_schedule', type: 'select', defaultValue: 'constant',
        label: 'H3 训练期 CFG 引导调度', label_en: 'H3 CFG schedule',
        desc: '控制无分类器引导蒸馏权重随时间步变化的调度曲线。', desc_en: 'CFG guidance schedule across sigmas.',
        options: [
          { value: 'constant', label: '恒定 (constant)' },
          { value: 'linear', label: '线性 (linear)' },
          { value: 'cosine', label: '余弦 (cosine)' },
        ],
      },
      {
        key: 'h3_cfg_scale_audio', type: 'number', defaultValue: '', min: 1, max: 16, step: 0.5,
        label: 'H3 音频流独立 CFG 倍率 (留空跟随视频)', label_en: 'H3 audio CFG scale',
        desc: '留空时与 h3_cfg_scale 共享统一数值。', desc_en: 'Audio-branch CFG scale; blank matches h3_cfg_scale.',
      },
      {
        key: 'h3_cfg_preservation_sigma_min', type: 'number', defaultValue: 0.0, min: 0, max: 1, step: 0.05,
        label: 'CFG 保留低噪屏蔽阈值 (sigma_min)', label_en: 'H3 CFG preservation sigma min',
        desc: '推荐 0.15 可切除极低噪区无意义的引导噪声放大；0 表示全程保留兼容旧行为。',
        desc_en: 'Skip CFG preservation below this sigma (0 = keep legacy full range).',
      },
      {
        key: 'h3_video_only', type: 'boolean', defaultValue: false,
        label: 'H3 仅训练视频分支（冻结/跳过音频流）', label_en: 'H3 video-only training',
        desc: '数据集中无配对音频或只需画面 LoRA 时跳过音频支路训练。',
        desc_en: 'Train only the video tower and bypass audio branches.',
      },
      {
        key: 'h3_condition_noise_clean', type: 'number', defaultValue: 0.999, min: 0, max: 1, step: 0.001,
        label: 'H3 清晰帧条件微扰保留比例', label_en: 'H3 clean frame conditioning noise',
        desc: '图生视频首帧/尾帧条件的清晰度保持比例（默认 0.999）。',
        desc_en: 'Noise retention ratio for clean reference frames in H3.',
      },
      {
        key: 'h3_unconditional_prompt', type: 'string', defaultValue: '',
        label: 'H3 无条件默认负向提示词', label_en: 'H3 unconditional prompt',
        desc: 'teacher matching / CFG 计算时使用的无条件基线文本。',
        desc_en: 'Unconditional baseline prompt used for H3 CFG evaluation.',
      },
      {
        key: 'h3_prune_adaln_on_load', type: 'boolean', defaultValue: false,
        label: 'H3 加载权重时裁剪冗余 AdaLN', label_en: 'H3 prune AdaLN on load',
        desc: '对原始官方包裁剪历史冗余表为低秩偏置投影以节省加载显存。',
        desc_en: 'Prune stock AdaLN tables into compact projections during model load.',
      },
      {
        key: 'h3_load_direct_to_device', type: 'boolean', defaultValue: false,
        label: 'H3 权重直接加载入显存 (0 swap)', label_en: 'H3 direct-to-device load',
        desc: 'blocks_to_swap=0 时直接将张量放入目标设备，避免在主机内存镜像一份完整 BF16 DiT。',
        desc_en: 'Load tensors directly onto GPU when swap is 0 to halve peak host RAM.',
      },
    ];
    if (!appendToSectionId(['h3-flow-settings', 'training-settings'], h3Fields)) {
      appendToAnchor(['h3_cfg_scale', 'h3_transformer_path'], h3Fields);
    }
  }

  // ── 4. Wan2.2 Family ─────────────────────────────────────────────────────────
  if (typeId.startsWith('wan22')) {
    appendToAnchor(['wan22_target_frames', 'wan22_model_variant', 'wan22_block_residency'], [
      {
        key: 'wan22_fps', type: 'number', defaultValue: 16, min: 1, max: 60, step: 1,
        label: 'Wan2.2 视频帧率 (FPS)', label_en: 'Wan2.2 FPS',
        desc: '训练与预览采样使用的默认视频帧率（Wan2.2 官方为 16 FPS）。',
        desc_en: 'Target frames per second for Wan2.2 training & preview.',
      },
      {
        key: 'wan22_sigma_stage_routing', type: 'boolean', defaultValue: false,
        label: 'Wan2.2 双塔高/低噪 σ 分段路由', label_en: 'Wan2.2 sigma stage routing',
        desc: '需配合主塔与副塔双权重：按噪声 sigma 自动分发给 high/low 专家塔训练。',
        desc_en: 'Route high- vs low-sigma training steps between dual Wan2.2 towers.',
      },
      {
        key: 'wan22_sigma_stage_boundary', type: 'number', defaultValue: 0.875, min: 0, max: 1, step: 0.025,
        label: 'Wan2.2 高/低塔切分边界 (sigma)', label_en: 'Wan2.2 sigma stage boundary',
        desc: 'sigma ≥ 该阈值走高频高噪塔，低于则走低噪细节塔（默认 0.875）。',
        desc_en: 'Sigma threshold switching from low- to high-noise tower.',
        visibleWhen: WAN_STAGE_ROUTING_ACTIVE,
      },
    ]);
  }

  // ── 5. Krea-2 Family ─────────────────────────────────────────────────────────
  if (typeId.startsWith('krea2')) {
    appendToAnchor(['krea2_training_mode', 'krea2_block_residency', 'pretrained_model_name_or_path'], [
      {
        key: 'krea2_attention_policy', type: 'select', defaultValue: 'safe',
        label: 'Krea-2 注意力数值策略', label_en: 'Krea-2 attention policy',
        desc: 'safe 保持严格标准 SDPA；flash2_opt_in 显式允许 FlashAttention-2（微弱 BF16 数值漂移）。',
        desc_en: 'safe enforces canonical SDPA; flash2_opt_in accepts bounded Flash2 BF16 drift.',
        options: [
          { value: 'safe', label: '标准 SDPA (safe)' },
          { value: 'flash2_opt_in', label: '显式启用 FlashAttention-2 (flash2_opt_in)' },
        ],
      },
      {
        key: 'krea2_max_text_length', type: 'number', defaultValue: 512, min: 32, max: 4096, step: 32,
        label: 'Krea-2 最大文本 Token 长度', label_en: 'Krea-2 max text length',
        desc: '文本编码及缓存一致性契约校验的最大序列长度（默认 512）。',
        desc_en: 'Max text sequence length enforced by Krea-2 encoder and cache contracts.',
      },
    ]);
  }

  // ── 6. FLUX.1 Family ─────────────────────────────────────────────────────────
  if (typeId === 'flux-lora' || typeId === 'flux-finetune' || typeId === 'flux-controlnet') {
    appendToAnchor(['ae', 'ae_path', 'pretrained_model_name_or_path'], [
      {
        key: 'flux_transformer_path', type: 'file', pickerType: 'model-file', defaultValue: '',
        label: '独立 FLUX Transformer 权重路径', label_en: 'Standalone FLUX transformer path',
        desc: '可选单独指定分离出来的 FLUX DiT transformer 权重（留空使用主底模路径）。',
        desc_en: 'Optional standalone FLUX transformer weight file.',
      },
    ]);
    const fluxOffloadFields = [
      {
        key: 'flux_block_offload_ratio', type: 'number', defaultValue: 100, min: 0, max: 100, step: 5,
        label: 'FLUX Block Offload 卸载比例 (%)', label_en: 'FLUX block offload ratio (%)',
        desc: '开启 FLUX 块卸载时迁移到主机的层比例（0~100%）。',
        desc_en: 'Percentage of FLUX transformer blocks eligible for offload.',
      },
      {
        key: 'flux_block_offload_min_param_mb', type: 'number', defaultValue: 50.0, min: 0, step: 5,
        label: 'FLUX 卸载模块最小参数阈值 (MB)', label_en: 'FLUX offload min param MB',
        desc: '小于此体量的轻量模块常驻 GPU 以减少无效传输开销。',
        desc_en: 'Minimum block size in MB eligible for FLUX offloading.',
      },
    ];
    if (!appendToAnchor(['flux_block_residency', 'blocks_to_swap'], fluxOffloadFields)) {
      appendToSectionId(['speed-settings', 'memory-offload-settings'], fluxOffloadFields);
    }
  }

  // ── 7. Qwen-Image / Qwen-Image-2 / MOSS-Image ────────────────────────────────
  if (typeId === 'qwen-image-lora' || typeId === 'qwen-image-finetune') {
    appendToAnchor(['qwen_image_block_residency', 'qwen_image_block_offload_pin_memory'], [
      {
        key: 'qwen_image_block_offload_ratio', type: 'number', defaultValue: 100, min: 0, max: 100, step: 5,
        label: 'Qwen-Image 块卸载比例 (%)', label_en: 'Qwen-Image offload ratio (%)',
        desc: '参与显存块卸载比例（0~100%）。', desc_en: 'Percentage of blocks to offload in Qwen-Image.',
      },
    ]);
  }
  if (typeId.startsWith('qwen-image-2')) {
    appendToAnchor(['vae', 'text_encoder', 'pretrained_model_name_or_path'], [
      {
        key: 'qwen_image_2_processor_path', type: 'folder', pickerType: 'folder', defaultValue: '',
        label: 'Qwen-Image-2 Processor 目录', label_en: 'Qwen-Image-2 processor path',
        desc: '可选单独指定多模态 Processor/Tokenizer 配置目录；留空自动沿用主底模目录。',
        desc_en: 'Optional HuggingFace Processor directory for Qwen-Image-2.',
      },
    ]);
    appendToAnchor(['qwen_image_2_block_residency', 'qwen_image_2_block_offload_pin_memory'], [
      {
        key: 'qwen_image_2_block_offload_ratio', type: 'number', defaultValue: 100, min: 0, max: 100, step: 5,
        label: 'Qwen-Image-2 块卸载比例 (%)', label_en: 'Qwen-Image-2 offload ratio (%)',
      },
    ]);
  }
  if (typeId.startsWith('moss-image')) {
    appendToAnchor(['moss_image_block_residency', 'moss_image_block_offload_gpu_slots'], [
      {
        key: 'moss_image_block_offload_ratio', type: 'number', defaultValue: 100, min: 0, max: 100, step: 5,
        label: 'MOSS-Image 块卸载比例 (%)', label_en: 'MOSS-Image offload ratio (%)',
      },
    ]);
  }

  return ctx.finalize();
});
