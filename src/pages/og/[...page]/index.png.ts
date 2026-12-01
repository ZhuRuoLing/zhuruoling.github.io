import type {APIRoute, GetStaticPaths, InferGetStaticPropsType} from 'astro';
import {getCollection} from 'astro:content';
import {bios, siteName} from '../../../data/profile';
import {renderSocialCard} from '../../../data/render-social-card';

export const getStaticPaths = (async () => {
    const posts = await getCollection('blog');
    return [
        {params: {page: undefined}, props: {title: siteName, description: bios[0]}},
        ...posts.map(({id, data}) => ({
            params: {page: `blog/${id}`},
            props: {
                title: data.title,
                description: data.description,
                date: data.date.toISOString().slice(0, 10),
            },
        })),
    ];
}) satisfies GetStaticPaths;

export const GET: APIRoute<InferGetStaticPropsType<typeof getStaticPaths>> = async ({props}) => {
    const image = await renderSocialCard(props);
    return new Response(new Uint8Array(image), {headers: {'Content-Type': 'image/png'}});
};
