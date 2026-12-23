// ADM-18: the applicant's page exists only with ADM18_APPLICATION_READY. Switched off, /rental-application answers like
// any other unknown address: 404 with the site's not-found page (the asset itself, asked for by name, answers 200).
export const onRequest = async ({ request, env, next }) => {
  if (env.ADM18_APPLICATION_READY === "1") return next();
  const page = await env.ASSETS.fetch(new URL("/404", request.url));
  return new Response(page.body, { status: 404, headers: page.headers });
};
