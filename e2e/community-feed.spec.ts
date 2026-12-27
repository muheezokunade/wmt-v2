import { expect,test } from '@playwright/test';

test('Community feed, composer and moderation fit the viewport',async({page})=>{
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
  await page.goto('/dev/community');
  await expect(page.getByText('Anonymous member',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Share with WMT, Aisha'})).toBeVisible(); // N-47: one prompt on every wall
  await page.getByRole('button',{name:'Felt this',exact:true}).click();
  await expect(page.getByRole('button',{name:'Felt this',exact:true})).toHaveAttribute('aria-pressed','true');
  expect(await fits()).toBe(true);
  await page.getByRole('button',{name:'Share with WMT, Aisha'}).click();
  await expect(page.getByRole('heading',{name:'New post'})).toBeVisible(); // N-42: the member picks the type
  await page.getByRole('radio',{name:'Rant'}).check();
  await expect(page.getByRole('button',{name:'Publish rant'})).toBeDisabled();
  // NEW-POST (approved 26 Dec): a rant starts with no name shown, so "Show my name" is off.
  await expect(page.getByRole('switch',{name:'Show my name'})).not.toBeChecked();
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
  await page.getByLabel('Add photos', { exact: true }).setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.getByText('Photo attached.')).toBeVisible();
  await page.getByRole('button', { name: 'Publish rant' }).click();
  await expect(page.getByRole('button', { name: /Show/ })).toHaveCount(0); // G-01: photos load by themselves
  const image = page.getByRole('img', { name: 'Photo attached to this Rant' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('Dec-54: a sample Rant can post 3 photos and swipe between them', async ({ page }) => {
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
  await page.getByLabel('Add photos', { exact: true }).setInputFiles(pngs.slice(0, 2).map((png, n) => ({
    name: `sample-${n}.png`, mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  })));
  await expect(page.getByText('2 photos attached.')).toBeVisible();
  await page.getByLabel('Add another photo', { exact: true }).setInputFiles({
    name: 'sample-2.png', mimeType: 'image/png', buffer: Buffer.from(pngs[2]!, 'base64'),
  });
  await expect(page.getByText('3 photos attached.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Photo 3 of 3' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Publish rant' }).click();
  const photos = page.getByRole('group', { name: /^3 photos/ });
  for (const n of [1, 2, 3]) {
    if (n > 1) await photos.press('ArrowRight');
    const image = photos.getByRole('img', { name: `Photo ${n} of 3` });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(40);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('G-01: photo Rants load in view, swipe, and open the caption in place', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/dev/community/photos');
  const post = page.getByRole('article').first();
  const photos = post.getByRole('group', { name: /^2 photos/ });
  await expect(photos.getByRole('img', { name: 'Photo 1 of 2' })).toBeVisible();
  const box = (await photos.boundingBox())!;
  const { width } = page.viewportSize()!;
  if (width >= 768 && width < 1024) expect(box.height).toBeCloseTo(420, 0); // tablet: cropped, so the words stay on screen
  else expect(Math.abs(box.height / box.width - 1.25)).toBeLessThan(0.01); // 4:5
  // The second photo, and the posts further down, wait for their turn.
  await expect(photos.getByRole('img', { name: 'Photo 2 of 2' })).toHaveCount(0);
  await expect(page.getByRole('article').last().getByRole('img', { name: 'Photo 1 of 4' })).toHaveCount(0);
  await expect(post.getByText('1/2', { exact: true })).toBeVisible();
  // A sideways swipe.
  await photos.evaluate((node) => node.scrollBy({ left: node.clientWidth * 0.8 }));
  await expect(post.getByText('2/2', { exact: true })).toBeVisible();
  await expect(photos.getByRole('img', { name: 'Photo 2 of 2' })).toBeVisible();
  await expect.poll(() => photos.evaluate((node) => Math.round(node.scrollLeft / node.clientWidth * 100))).toBe(100);
  await photos.press('ArrowLeft');
  await expect(post.getByText('1/2', { exact: true })).toBeVisible();
  // RANT-LINKEDIN: four lines, then "…see more" opens all of it, without leaving the feed.
  // COMMUNITY-MOCKUP: the caption starts with the name in bold, Instagram's way, then the words.
  const caption = post.getByText(/Sat in traffic for 3 hours/);
  const before = (await caption.boundingBox())!.height;
  await post.getByRole('button', { name: '… see more' }).click();
  await expect(post.getByRole('button', { name: '… see more' })).toHaveCount(0);
  expect((await caption.boundingBox())!.height).toBeGreaterThan(before);
  await expect(page).toHaveURL(/\/photos$/);
  // Further down: four photos, and quick key presses add up.
  const last = page.getByRole('article').last();
  const four = last.getByRole('group', { name: /^4 photos/ });
  await four.scrollIntoViewIfNeeded();
  await expect(four.getByRole('img', { name: 'Photo 1 of 4' })).toBeVisible();
  await four.press('ArrowRight');
  await four.press('ArrowRight');
  await four.press('ArrowRight');
  await expect(last.getByText('4/4', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('G-01: a photo that fails says so in its frame and can be tried again', async ({ page }) => {
  await page.goto('/dev/community/photos?state=error');
  const post = page.getByRole('article').first();
  await expect(post.getByText('This attachment couldn’t be opened.')).toBeVisible();
  await post.getByRole('button', { name: 'Try again' }).click();
  await expect(post.getByRole('img', { name: 'Photo 1 of 2' })).toBeVisible();
});
