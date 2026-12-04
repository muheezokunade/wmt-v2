import { expect,test } from '@playwright/test';

test('Community feed, composer and moderation fit the viewport',async({page})=>{
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
  await page.goto('/dev/community');
  await expect(page.getByText('Anonymous',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Felt this',exact:true}).click();
  await expect(page.getByRole('button',{name:'You felt this'})).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button',{name:'New post'}).click();
  await expect(page.getByRole('heading',{name:'New post'})).toBeVisible();
  await expect(page.getByLabel('Post anonymously')).toBeChecked();
  expect(await fits()).toBe(true);
  await page.getByRole('button',{name:'Back'}).click();
  await page.getByRole('link',{name:'Moderation queue'}).click();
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
  await page.getByLabel('Add a photo').setInputFiles({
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
