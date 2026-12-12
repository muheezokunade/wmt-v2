import { expect,test } from '@playwright/test';

test('Community feed, composer and moderation fit the viewport',async({page})=>{
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
  await page.goto('/dev/community');
  await expect(page.getByText('Anonymous',{exact:true})).toBeVisible();
  await expect(page.getByText('What’s weighing on you today?')).toBeVisible(); // finding 18: the Rant wall's own prompt
  await page.getByRole('button',{name:'Felt this',exact:true}).click();
  await expect(page.getByRole('button',{name:'You felt this'})).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button',{name:'New post'}).click();
  await expect(page.getByRole('heading',{name:'New post'})).toBeVisible();
  await expect(page.getByLabel('Post anonymously', { exact: true })).toBeChecked();
  expect(await fits()).toBe(true);
  // UI audit finding 18: the queue is reached from You's admin rows, not from the member feed.
  await expect(page.getByRole('link',{name:'Moderation queue'})).toHaveCount(0);
  await page.goto('/dev/community/moderation');
  await page.getByRole('button',{name:'Hide post'}).click();
  await expect(page.getByText('No reports waiting.')).toBeVisible();
  expect(await fits()).toBe(true);
  expect(errors).toEqual([]);
});

test('a sample Rant can attach and display a photo without uploading to staging', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/dev/community/new');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await page.getByLabel('Add a photo', { exact: true }).setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.getByText('Photo attached.')).toBeVisible();
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await page.getByRole('button', { name: 'Show photo' }).click();
  const image = page.getByRole('img', { name: 'Photo attached to this Rant' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('Dec-54: a sample Rant can post 3 photos and show them as a gallery', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/dev/community/new');
  const pngs = await page.evaluate(() => ['#0f6e62', '#2c64a0', '#7a4a9b'].map((colour) => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 30;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, 40, 30);
    return canvas.toDataURL('image/png').split(',')[1]!;
  }));
  await page.getByLabel('Add a photo', { exact: true }).setInputFiles(pngs.slice(0, 2).map((png, n) => ({
    name: `sample-${n}.png`, mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  })));
  await expect(page.getByText('2 photos attached.')).toBeVisible();
  await page.getByLabel('Add another photo', { exact: true }).setInputFiles({
    name: 'sample-2.png', mimeType: 'image/png', buffer: Buffer.from(pngs[2]!, 'base64'),
  });
  await expect(page.getByText('3 photos attached.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Photo 3 of 3' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await page.getByRole('button', { name: 'Show 3 photos' }).click();
  for (const n of [1, 2, 3]) {
    const image = page.getByRole('img', { name: `Photo ${n} of 3 attached to this Rant` });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(40);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
