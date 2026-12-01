---
title: 关于如何把FidelityFX Single Pass Downsampler Port 至 Minecraft
description: 这堆显卡驱动是怎么把竹猫坑了的
date: 2026-11-30
tags:
  - FidelityFX
  - OpenGL
  - Minecraft
---

# 作案动机

笔者是一位图形学新苦手，在优化Minecraft Mod渲染的流程中不可避免的会想到如何把自己所了解到的**酷炫**技术应用到实际上去。

众所周知，Minecraft的`BlockEntityRenderer`会渲染被墙遮挡的物体，Minecraft只对它做了简单的视锥剔除。

而被墙遮挡的物体并不会在Framebuffer上写入任何实际的像素，这无疑造成了资源浪费，那么有没有一款基米技术可以让这些物体不渲染呢？

当然！这款技术叫做**遮挡剔除**!

# 简易原理

遮挡剔除，顾名思义，是一款可以判断场景物体是否被遮挡从而进行[条件性渲染](https://wikis.khronos.org/opengl/Vertex_Rendering#Conditional_rendering)的技术。

遮挡剔除其中的一种实现的大致流程如下：

- 绘制遮挡体（只写入深度）
- 在深度图上采样，判断被遮挡体的**最近**深度值是否被遮挡
  > 此处使用的被遮挡体通常是一个低顶点数模型，甚至是一个碰撞箱盒  
  > 这种判断方式是保守的
- 以**你喜欢的任意方式**避免绘制被遮挡的物体


在以上的流程中有一个优化点：采样深度图。

优化方式也~~大概~~很简单，让我们采样时采用深度图的Mipmap，而不是原始图像。采样Mipmap可以有效降低采样次数，可以有效降低显存带宽需求，从而让我们的遮挡判定跑的更快。我们把这种技术称作**Hierarchical Z-Buffer**。

## 为什么采用 FidelityFX Single Pass Downsampler

在这种保守遮挡剔除的实现中，对Mipmap有一个很简单的要求：生成时使用max归约。也就是说：第 $n$ 层的像素 $p$ 对应的第 $n-1$ 层图像，计算像素 $p$ 的方式必须是取第 $n-1$ 层的四个像素的最大值。

设第 $n$ 层像素 $p$ 的坐标为 $(x, y)$，深度值记为 $D_n(x, y)$，坐标从 $0$ 开始。上一层对应的 $2\times 2$ 像素块左上角是 $(2x, 2y)$，因此

$$
D_n(x,y) = \max\!\left\{
\begin{array}{ll}
D_{n-1}(2x, 2y), & D_{n-1}(2x+1, 2y), \\
D_{n-1}(2x, 2y+1), & D_{n-1}(2x+1, 2y+1)
\end{array}
\right\}.
$$

OpenGL中有一个命令可以用来生成Mipmap：`glGenerateTextureMipmap`，但是它并没有规定降采样所使用的算法，只是建议使用box filter作为默认算法，同样地，我们也无法指定它使用何种算法。

> No particular filter algorithm is required, though a box filter is recommended as the default filter.
>
> — Khronos Group，[OpenGL 4.6 (CoreProfile)§ 8.14.4 Manual Mipmap Generation](https://registry.khronos.org/OpenGL/specs/gl/glspec46.core.pdf#page=289)

如果使用普通的Pixel Shader或多pass Compute Shader进行计算，使用一些简单的数学可以得出，生成3840x2160分辨率所需的pass数量大约是11。

经过和大手子群友进行一些交流之后，笔者了解到有一款技术叫做 [FidelityFX Single Pass Downsampler](https://gpuopen.com/fidelityfx-spd/)，拥有在单个Compute Pass中生成至多12层Mipmap一般的能力，且允许我们自定义降采样使用的归约算法。




