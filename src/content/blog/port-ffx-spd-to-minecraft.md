---
title: 关于如何把 FidelityFX Single Pass Downsampler Port 至 Minecraft
description: When I get my hands on Khronos Group things
date: 2026-11-30
tags:
  - FidelityFX
  - OpenGL
  - Minecraft
---

## 作案动机

笔者是一位图形学新苦手，在优化 Minecraft Mod 渲染的流程中不可避免的会想到如何把自己所了解到的**酷炫**技术应用到实际上去。

众所周知，Minecraft 的 `BlockEntityRenderer` 会渲染被墙遮挡的物体，Minecraft 只对它做了简单的视锥剔除。

而被墙遮挡的物体并不会在 Framebuffer 上写入任何实际的像素，这无疑造成了资源浪费，那么有没有一款基米技术可以让这些物体不渲染呢？

当然！这款技术叫做**遮挡剔除**!

## 简易原理

遮挡剔除，顾名思义，是一款可以判断场景物体是否被遮挡从而进行[条件性渲染](https://wikis.khronos.org/opengl/Vertex_Rendering#Conditional_rendering)的技术。

遮挡剔除其中的一种实现的大致流程如下：

- 绘制遮挡体（只写入深度）
- 在深度图上采样，判断被遮挡体的**最近**深度值是否被遮挡
  > 此处使用的被遮挡体通常是一个低顶点数模型，甚至是一个碰撞箱盒  
  > 这种判断方式是保守的
- 以**你喜欢的任意方式**避免绘制被遮挡的物体


在以上的流程中有一个优化点：采样深度图。

优化方式也~~大概~~很简单，让我们采样时采用深度图的 Mipmap，而不是原始图像。采样 Mipmap 可以有效降低采样次数，可以有效降低显存带宽需求，从而让我们的遮挡判定跑的更快。我们把这种技术称作 **Hierarchical Z-Buffer**。

## 为什么采用 FidelityFX Single Pass Downsampler

在这种保守遮挡剔除的实现中，对 Mipmap 有一个很简单的要求：生成时使用 max 归约。也就是说：第 $n$ 层的像素 $p$ 对应的第 $n-1$ 层图像，计算像素 $p$ 的方式必须是取第 $n-1$ 层的四个像素的最大值。

设第 $n$ 层像素 $p$ 的坐标为 $(x, y)$，深度值记为 $D_n(x, y)$，坐标从 $0$ 开始。上一层对应的 $2\times 2$ 像素块左上角是 $(2x, 2y)$，因此

$$
D_n(x,y) = \max\!\left\{
\begin{array}{ll}
D_{n-1}(2x, 2y), & D_{n-1}(2x+1, 2y), \\
D_{n-1}(2x, 2y+1), & D_{n-1}(2x+1, 2y+1)
\end{array}
\right\}.
$$

OpenGL 中有一个命令可以用来生成 Mipmap：`glGenerateTextureMipmap`，但是它并没有规定降采样所使用的算法，只是建议使用 box filter 作为默认算法，同样地，我们也无法指定它使用何种算法。

> No particular filter algorithm is required, though a box filter is recommended as the default filter.
>
> — Khronos Group，[OpenGL 4.6 (CoreProfile)§ 8.14.4 Manual Mipmap Generation](https://registry.khronos.org/OpenGL/specs/gl/glspec46.core.pdf#page=289)

如果使用普通的 Pixel Shader 或多 pass Compute Shader 进行计算，使用一些简单的数学可以得出，如果每个 pass 只生成一级 Mipmap，那么生成 3840x2160 分辨率图像所需的 pass 数量是 11。

经过和大手子群友进行一些交流之后，笔者了解到有一款技术叫做 [FidelityFX Single Pass Downsampler](https://gpuopen.com/fidelityfx-spd/)（以下简称 FFX SPD），拥有在单个 Compute Pass 中生成至多 12 层 Mipmap 一般的能力，且允许我们自定义降采样使用的归约算法。

## 第 -1 关：那我缺的 Compute 这块谁给我补啊

众所周知，Minecraft 的 [RHI](https://docs.o3de.org/docs/atom-guide/dev-guide/rhi/rhi/)，那个叫做 Blaze3D（现在叫 RenderPearl）的东西，是没有 Compute Shader 支持的。

而 FFX SPD 硬需求 Compute Shader，怎么才能在 Minecraft 里用上 Compute Shader 呢？

此时让我们引入一款饺子醋：[AnvilLib](https://github.com/Anvil-Dev/AnvilLib) 的 rendering 模块，它提供了对 Blaze3D 的扩展，尤其是 Compute Shader。

至此前提条件都准备好了，可以开工了。

## 第 0 关：处理 shader 文件

移植的第一步是先让 shader 文件在 Minecraft 上能够编译，此时笔者下载了 FFX SDK 并打开了 `ffx_spd.h` 文件。不难猜到当笔者看到这样的文件时是什么表情：

```hlsl
FFX_GROUPSHARED FfxFloat32 spdIntermediateR[16][16];
FFX_GROUPSHARED FfxFloat32 spdIntermediateG[16][16];
FFX_GROUPSHARED FfxFloat32 spdIntermediateB[16][16];
FFX_GROUPSHARED FfxFloat32 spdIntermediateA[16][16];

FfxFloat32x4 SpdLoadSourceImage(FfxInt32x2 tex, FfxUInt32 slice)
{
  #if defined SPD_LINEAR_SAMPLER
  return SampleSrcImage(tex, slice);
  #else
  return LoadSrcImage(tex, slice);
  #endif // SPD_LINEAR_SAMPLER
}
```

很明显这堆 `FfxFloat32` `FfxInt32x2` 都在某个神秘的头文件中定义，用来实现跨 shader 语言的可移植性，在这里是 [HLSL](https://learn.microsoft.com/zh-cn/windows/win32/direct3dhlsl/dx-graphics-hlsl) 和 [GLSL](https://wikis.khronos.org/opengl/Core_Language_(GLSL))。

当然里面还有一部分 CPU 侧代码，不过那看起来*不太*重要。

接下来：
```bash
codex exec "把当前FFX SDK的SPD shader部分展开include，去除include的未使用的define等内容，保留原文件注释尤其是license，交付一份可在本机vulkan环境编译的glsl文件，不要犯错误。"
```

然后笔者就得到了一份长 680 行的 glsl 文件。

但是 FFX SDK 中 [SRV](https://learn.microsoft.com/en-us/windows/win32/direct3d12/resource-binding-in-hlsl) 的 binding slot 从 1000 开始编号，[UAV](https://learn.microsoft.com/zh-cn/windows/win32/direct3d12/typed-unordered-access-view-loads) 从 2000 开始，Constant Buffer 从 3000 开始，这在 Minecraft 26.1 采用的 OpenGL 中是行不通的。

如果直接把这个文件喂给 OpenGL driver，会喜提编译器发生的一个大逼斗。

```log
0(64) : error C3012: invalid value '3000' for layout qualifier 'binding'
```

除此之外，Vulkan 版的 SPD shader 还分离了 sampler 和 texture，显式规定了使用 0 号 descriptor set，显式指定 `rw_input_downsample_src_mid_mip` 等 `image2D` 为 `rgba32f` 格式。

修复以上所有问题之后，还剩下一个最令人[蒙古](https://zh.wikipedia.org/wiki/%E8%92%99%E5%8F%A4%E5%9B%BD)的错误：

```log
0(36) : error C3018: invalid value 0 (array size 13) for layout specifier 'binding'
```

能工智人调用 `web_search` 工具后得出问题原因，原来是笔者使用的 NVIDIA GeForce RTX 4070 至多只支持 8 个 Image Uniform，而这个 `image2D` 数组的每个元素都占用一个单独的 Image Uniform 槽位。

这时候打开 [GpuInfo](https://opengl.gpuinfo.org/listreports.php?capability=GL_MAX_COMPUTE_IMAGE_UNIFORMS) 查看 `GL_MAX_COMPUTE_IMAGE_UNIFORMS` 的分布，值为 8 的那部分几乎是清一色的 NVIDIA。

而 OpenGL 4.6 Spec 要求的 `GL_MAX_COMPUTE_IMAGE_UNIFORMS` 最低值也是 8，现在可以开始表扬 NVIDIA 完美完成了遵循规范的工作了。

## 第 1 关：那我缺的 Image Uniform 容量这块谁给我补啊

依旧对大手子群友进行一个求助，得到了一款名为 [ARB_bindless_texture](https://wikis.khronos.org/opengl/Bindless_Texture) 的扩展。

<img src="/blog/meme/when_i_get_my_hands_on_khronos_group.jpg" alt="When I get my hands on Khronos Group" width="150" style="max-width: 100%; height: auto;">

同样在 [GpuInfo](https://opengl.gpuinfo.org/listreports.php?extension=GL_ARB_bindless_texture) 查询 `ARB_bindless_texture`，粗略翻看可以得出大部分近现代 GPU 都支持此扩展的结论。

于是对 shader 做如下修改，创建一个用于 `ARB_bindless_texture` 扩展使用的 shader 文件：

```diff
@@ -1 +1,2 @@
 #version 460 core
+#extension GL_ARB_bindless_texture : require
@@ -86,3 +87,2 @@
-// replace huge binding slot in original shader 2002 to 4
 // change format from rgba32f to r32f because we are handling depth texture
-layout (/*set = 0, */binding = 2, r32f) uniform image2D rw_input_downsample_src_mips[SPD_MAX_MIP_LEVELS + 1];
+layout (/*set = 0, */bindless_image, r32f) uniform image2D rw_input_downsample_src_mips[SPD_MAX_MIP_LEVELS + 1];
```

然后[爆改](https://github.com/Anvil-Dev/AnvilLib/pull/95/commits/0c0cff61438a6b55e16f356a0016bf16bad6a947) AnvilLib，让它支持这款妙妙扩展。

尽管这部分爆改设计的很基米，更是在之后（潜在）的 Vulkan 移植中形如<diangun>棍木</diangun>，但是他工作。

## 第 2 关：Nsight Graphics 认为图像是<diangun>棍木</diangun>

修改完我们的饺子醋之后，接下来是正式实现 FFX SPD 逻辑的时间了。要对 Minecraft 的深度图进行处理，大致分为两步：

- 将原始深度图像长宽对齐到 64 的整数倍并在空白部分填 1，同时转换为 r32f 格式
  > Minecraft 在 26.1 版本不使用 Reverse-Z，所以这没问题
- 发起真正的 SPD 计算

如果一切都工作正常，此时笔者理应在 Nsight Frame Capture 中看到深度图的各级 Mipmap 被生成出来。

<div style="flex-direction: column">
  <img src="/blog/port-ffx-spd-to-minecraft/where_is_my_image.png" alt="抱歉，今天不行。" width="450" style="max-width: 100%; height: auto;">
  <img src="/blog/port-ffx-spd-to-minecraft/not_really_undefined.png" alt="好的，今天可以。" width="450" style="max-width: 100%; height: auto;">
</div>

*抱歉，今天不行。*

看起来 Nsight 对生成的图像存在一些意见。但如果切换到 Memory 页面，能看到显存中**似乎**写入了正确的数据。

好在 Nsight 提供了右键复制为 CSV 的功能，在驾驶[开放人工智能公司](http://openai.com/)的聊天用[生成式预训练变换器](https://www.ultralytics.com/zh/glossary/gpt-generative-pre-trained-transformer)
为笔者制造一份能够将 CSV 转换为图像的脚本后，笔者得到了如下图像。

<img src="/blog/port-ffx-spd-to-minecraft/hiz_mip_chain_image_1.png" alt="HierarchicalZ Mip Chain Image #1" width="500" style="max-width: 100%; height: auto;">

这张图像是 Mip Chain 的第一层，它的分辨率为 448x256，游戏视口大小为 854x480，向上取整分辨率到 64 的整数倍并填充后的图像大小为 896x512。

笔者随后用同样的方式验证了各级 Mipmap，现在它在 NVIDIA GPU 上正常工作了。

*好的，今天可以。*

## 第 3 关：我 chovy 你写驱动给我写好了啊

通过购入一台新的旧电脑的魔法，笔者得到了可以用来测试的 Intel Arc 核显机器，这台机器使用 Intel Ultra 5 125H。

在这台设备上安装 Minecraft 并配置测试 Mod，笔者得到了：

```plaintext
#
# A fatal error has been detected by the Java Runtime Environment:
#
#  EXCEPTION_ACCESS_VIOLATION (0xc0000005) at pc=0x00007ff980f97623, pid=2216, tid=7268
#
# JRE version: OpenJDK Runtime Environment Microsoft-14951867 (25.0.4.1+1) (build 25.0.4.1+1-LTS)
# Java VM: OpenJDK 64-Bit Server VM Microsoft-14951867 (25.0.4.1+1-LTS, mixed mode, sharing, tiered, compressed oops, compact obj headers, g1 gc, windows-amd64)
# Problematic frame:
# C  [igxelpgicd64.dll+0xb97623]
#
```

**_驱  动  炸  了_**

查看调用栈发现错误出在 `GL43C.glDispatchCompute(III)V` 内，对 Intel OpenGL ICD 的调用。

```plaintext
Stack: [0x00000049fb400000,0x00000049fb500000],  sp=0x00000049fb4fd9e0,  free space=1014k
Native frames: (J=compiled Java code, j=interpreted, Vv=VM code, C=native code)
C  [igxelpgicd64.dll+0xb97623]  (no source info available)
C  [igxelpgicd64.dll+0xb9df09]  (no source info available)
C  [igxelpgicd64.dll+0xaabb13]  (no source info available)
C  [igxelpgicd64.dll+0xebdd42]  (no source info available)
C  [igxelpgicd64.dll+0xebe111]  (no source info available)
C  0x000002306925d1d3  (no source info available

The last pc belongs to native method entry point (kind = native) (printed below).
Java frames: (J=compiled Java code, j=interpreted, Vv=VM code)
j  org.lwjgl.opengl.GL43C.glDispatchCompute(III)V+0
j  org.lwjgl.opengl.ARBComputeShader.glDispatchCompute(III)V+3
j  com.mojang.blaze3d.opengl.GlCommandEncoder.alrDispatchWorkgroups(III)V+3 minecraft@26.1.2
j  dev.anvilcraft.lib.v2.rendering.extension.blaze3d.compute.pipeline.gl.GlComputePassBackend.dispatchWorkgroups(III)V+11 anvillib_rendering@2.0.0
```

笔者此时对 Intel 驱动的行为正确性有十分甚至九分的怀疑，可惜笔者不会逆向...但是笔者驾驶的[溜溜梅](https://en.wikipedia.org/wiki/Large_language_model)会，开蹬。

溜溜梅在逆向驱动后指出，Intel 驱动对 `glUniformHandleui64vARB` 的实现中，读参数数组指针使用的 stride 不正确，还只给起始 location 设置 `0x08` 标志。

传入数组是一个 `uint64_t` 数组，但是却使用了 16 字节作为 stride 读，驱动读出来就变成了这样：

```plaintext
0:001> db 0x210c5032f60 L0x70
00000210`c5032f60  00 10 00 00 01 00 00 00-00 30 00 00 01 00 00 00  .........0......
00000210`c5032f70  00 50 00 00 01 00 00 00-00 70 00 00 01 00 00 00  .P.......p......
00000210`c5032f80  00 90 00 00 01 00 00 00-00 b0 00 00 01 00 00 00  ................
00000210`c5032f90  00 10 00 00 01 00 00 00-60 97 04 ab 10 02 00 00  ........`.......
00000210`c5032fa0  3a 4c 6a 61 76 61 2f 6c-63 74 3b 3e 28 49 54 56  :Ljava/lct;>(ITV
00000210`c5032fb0  69 6d 69 2f 64 73 69 2f-2f 69 6e 74 73 2f 49 6e  imi/dsi//ints/In
00000210`c5032fc0  61 69 72 3c 54 56 3b 3e-01 00 00 00 10 02 00 00  air<TV;>........
```

*（罐头笑声）*

在后续的 `glDispatchCompute` 时，由于列表从第二项开始缺少 0x08 标记，驱动从第二项开始取 handle 的低 32 位（0x00003000）当成了内部表索引，考虑到逆向结果中数组只有 8 长度，真是一场酣畅淋漓的越界读。

**我 chovy 你写驱动给我写好了啊**

依照溜溜梅给出的结论写一个 workaround：

```java
/// Query the location of array uniform as base location and set each element separately
private void alrBindTextureHandleMultipleIntelBaseLocation(
    NamedUniformAccess namedUniformAccess,
    String name,
    List<TextureHandle> handle
) {
    int i = 0;
    int locationStart = namedUniformAccess.getUniformLocation(name, this.backendExtension);
    if (locationStart == -1) return;
    for (TextureHandle textureHandle : handle) {
        ARBBindlessTexture.glUniformHandleui64ARB(locationStart + i++, handleId(textureHandle));
    }
}
```

## 后记：不要超出自己的职责范围

到现在笔者所移植的 SPD 终于在各个不同品牌 GPU 上正常的工作，这款技术是来自 AMD 的，那想必不至于在 AMD 的 GPU 上出什么奇异问题。

于是笔者编写完成遮挡剔除的剩余部分，然后在各家机器上进行测试。

笔者尝试从笔者的 CPU 附赠的 AMD Radeon(TM) Graphics 渲染 Minecraft，遮挡剔除正在胡乱剔除要渲染的对象，依旧进行一个老虎机的摇。

经排查，问题出在非 bindless 版 shader 的遮挡剔除获取深度图上，Codex 给出的解决方案十分的奇异：

```glsl
float loadHiZ(int mip, ivec2 coord) {
    switch (mip) {
        case 0: return imageLoad(uInputs[0], coord).r;
        case 1: return imageLoad(uInputs[1], coord).r;
        case 2: return imageLoad(uInputs[2], coord).r;
        case 3: return imageLoad(uInputs[3], coord).r;
        case 4: return imageLoad(uInputs[4], coord).r;
        case 5: return imageLoad(uInputs[5], coord).r;
        case 6: return imageLoad(uInputs[6], coord).r;
        case 7: return imageLoad(uInputs[7], coord).r;
        case 8: return imageLoad(uInputs[8], coord).r;
        case 9: return imageLoad(uInputs[9], coord).r;
        case 10: return imageLoad(uInputs[10], coord).r;
        case 11: return imageLoad(uInputs[11], coord).r;
        case 12: return imageLoad(uInputs[12], coord).r;
        default: return 1.0;
    }
}
```

在此之前剔除判定 shader 中写的则是:

```glsl
float d = imageLoad(uInputs[mip], ivec2(x, y)).r;
```
依旧，对 GLSL Spec 进行一个咨询：

> When aggregated into arrays within a shader, images can only be indexed with a dynamically uniform integral expression, otherwise results are undefined.
> 
> [GLSL 4.60 §4.1.7.2「Images」 Page 41](https://registry.khronos.org/OpenGL/specs/gl/GLSLangSpec.4.60.pdf#page=41)

这里的 `dynamically uniform` 在 28 页有定义如下：

> An invocation group is the complete set of invocations collectively processing a particular compute workgroup or graphical operation, where the scope of a "graphical operation" is implementation-dependent, but at least as large as a single triangle or patch, and at most as large as a single rendering command, as defined by the client API.
> 
> An expression is dynamically uniform for a dynamic instance consuming it when its value is the same for all invocations (in the invocation group) that execute that dynamic instance.
> 
> [§3.8.2「Dynamically Uniform Expressions and Uniform Control Flow」 Page 28-29 ](https://registry.khronos.org/OpenGL/specs/gl/GLSLangSpec.4.60.pdf#page=28)

由于笔者写的 shader 中 mip 变量并不满足这个要求，于是 GPU 看心情返回了不知道什么东西。

<img src="/blog/meme/when_i_get_my_hands_on_khronos_group.jpg" alt="When I get my hands on Khronos Group" width="150" style="max-width: 100%; height: auto;">

**_至此，已成艺术。_**

