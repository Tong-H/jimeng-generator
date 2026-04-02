---
name: jimeng-generator
description: >
  Generate AI images using Jimeng based on any user-specified description. Optionally, per user instruction, draft engaging captions and publish the generated images to Xiaohongshu using the Xiaohongshu MCP.
---

# Jimeng Image Generation & Xiaohongshu Publishing

This skill allows you to generate AI images based on any description provided by the user. After the images are generated, if the user instructs you to do so, you can draft an engaging caption and publish the images directly to Xiaohongshu.

## 1. Image Generation via Jimeng
To generate images, you must use the local Jimeng Image Generation API.
- **Documentation:** Read `jimeng-generator-guide.md` (in the project root) to understand how to start the server and use the API.
- **Process:**
  1. Ensure the server is running (`npm run start` in the project root).
  2. Check the status (`GET http://localhost:3009/status`). If not logged in, ask the user to log in manually.
  3. Generate images by sending a `POST` request to `http://localhost:3009/generate` with a detailed prompt based on the **user's specific description**.
  4. While waiting, poll `GET http://localhost:3009/progress` every 5–10 seconds and report incremental progress to the user (e.g., "4/12 images ready so far").
  5. Wait for the generation to complete and retrieve the image paths.
  6. Present the generated images to the user.

## 2. Draft Xiaohongshu Caption (If requested by user)
If the user instructs you to publish to Xiaohongshu, first create a highly engaging Xiaohongshu (Little Red Book) caption for the generated images:
- Use an attention-grabbing headline.
- Include relevant emojis.
- Keep the tone trendy, authentic, and relatable.
- Add appropriate hashtags at the end (e.g., #AIart #ThemeName).
- Show the drafted caption to the user for approval if necessary.

## 3. Publish to Xiaohongshu (If requested by user)
Once the images are generated and the user confirms they want to publish:
- Use the available Xiaohongshu MCP tools to publish the post.
- Attach the generated image paths and the drafted caption.
- Confirm successful publication with the user by providing the post details or link.

## 4. Batch

Users can define a batch of image generation tasks in `./tasks.json` (located in this skill's directory). Each task is executed one at a time — one task per run.

### `tasks.json` format

```json
[
  {
    "status": "pending",
    "prompt": "赛博朋克未来城市，霓虹雨夜，街角机械猫",
    "image_number": 12,
    "image_ratio": "3:4",
    "image_resolution": "2k"
  },
  {
    "status": "pending",
    "prompt": "春日樱花公园，少女撑伞，胶片风格",
    "image_number": 8
  }
]
```

- `status`: `"pending"` or `"done"`
- `prompt` (required): The image description / prompt
- `image_number` (required): How many images to generate. Any positive integer is valid.
- `image_ratio` (optional): e.g. `"3:4"`, `"16:9"`, `"1:1"`
- `image_resolution` (optional): e.g. `"2k"`, `"4k"`

### Execution process

When asked to run the task queue (e.g. triggered by a cron job or manually):

1. Read `./tasks.json` and find the first task where `status === "pending"`.
2. If no pending task exists, stop and notify the user that all tasks are done.
3. Call `POST /generate` with `imageNumber` set to the task's `image_number`. The server handles splitting into multiple generation calls internally and returns exactly `image_number` image paths.
4. Draft a Xiaohongshu caption based on `prompt`.
5. Publish to Xiaohongshu using the MCP tool with all collected image paths and the caption.
6. After successful publication, update the task's `status` to `"done"` in `./tasks.json`.
7. Stop — only one task is executed per run.

### Setting up a daily cron job

To run one task automatically every day at 10:00, set up a cron job in OpenClaw:

> "Set up a daily cron job at 10:00 to run the jimeng task queue."

OpenClaw will use its scheduling tools to trigger the task queue execution at the specified time.
