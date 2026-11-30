import type { APIRoute } from 'astro';
import { makeResume, renderResumePdf } from '@gze1206/resume-pdf';
import { getProfile } from '../lib/content';
import { getVisibleExperiences } from '../lib/experience';
import { getPortfolio } from '../lib/portfolio';

export const GET: APIRoute = async () => {
  const [profile, experiences, projects] = await Promise.all([
    getProfile(),
    getVisibleExperiences(),
    getPortfolio(),
  ]);
  const resume = makeResume({ profile: profile.data, experiences, projects }, 'public');
  const bytes = await renderResumePdf(resume);
  return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'application/pdf' } });
};
