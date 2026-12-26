import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';
import { GhlPublishPanel, ImageGenerationStudio } from './FleetIntegrations';

function jsonResponse(body) {
  return Promise.resolve({
    ok: true,
    json: async () => body,
  });
}

beforeEach(() => {
  localStorage.clear();
  global.fetch = jest.fn(() => Promise.resolve({
    ok: true,
    json: async () => ({ configured: false }),
  }));
});

test('renders the marketing studio', () => {
  render(<App />);
  expect(screen.getAllByText(/marketing powerhouse/i).length).toBeGreaterThan(0);
  expect(screen.getByText(/no clients yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/learn react/i)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /set api key/i })).toBeInTheDocument();
});

test('shows the api key as set when the server has one', async () => {
  global.fetch = jest.fn(() => Promise.resolve({
    ok: true,
    json: async () => ({ configured: true }),
  }));
  render(<App />);
  expect(await screen.findByRole('button', { name: /api key set/i })).toBeInTheDocument();
});

test('loads clients saved on the server', async () => {
  global.fetch = jest.fn((url) => {
    if (String(url).includes("/api/studio")) {
      return jsonResponse({
        clients: [{ id: "c1", businessName: "Northwind Studio", brandVoice: "Bold" }],
        activeClientId: "c1",
        brief: { brand: "Northwind Studio", audience: "", objective: "Awareness", tone: "Bold", keyMessage: "", constraints: "" },
        library: [],
        approvals: [],
        calendar: [],
        tracking: [],
        templates: [],
        voice: { samples: "", profile: "" },
        blogs: [],
        blogCalendar: [],
      });
    }
    return jsonResponse({ configured: false, imageStudioUrl: "" });
  });
  render(<App />);
  expect((await screen.findAllByText("Northwind Studio")).length).toBeGreaterThan(0);
});

test('links a saved post to image studio', async () => {
  localStorage.setItem("mp.active", JSON.stringify("library"));
  localStorage.setItem("mp.clients", JSON.stringify([{ id: "c1", businessName: "Northwind Studio", brandVoice: "Bold" }]));
  localStorage.setItem("mp.library", JSON.stringify([
    { platform: "LinkedIn", text: "Launch day post", savedAt: "2026-09-30T00:00:00.000Z", clientId: "c1" },
  ]));
  global.fetch = jest.fn((url) => {
    if (String(url).includes("/api/config")) return jsonResponse({ imageStudioUrl: "http://images.example" });
    if (String(url).includes("/api/studio")) return jsonResponse({ clients: [] });
    return jsonResponse({ configured: false });
  });
  render(<App />);
  const link = await screen.findByRole("link", { name: /make the image/i });
  const href = new URL(link.getAttribute("href"));
  expect(href.origin).toBe("http://images.example");
  expect(href.searchParams.get("prompt")).toBe("Launch day post");
  expect(href.searchParams.get("client")).toBe("Northwind Studio");
  expect(href.searchParams.get("style")).toBe("Bold");
});

test('the client form asks who they sell to', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /add new client/i }));
  expect(screen.getByText('Target Audience')).toBeInTheDocument();
  expect(screen.getByText('What do you refuse to do?')).toBeInTheDocument();
  expect(screen.getByText('What bothers you about your industry?')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /build voice card/i })).toBeInTheDocument();
  expect(screen.queryByText('Environment')).not.toBeInTheDocument();
  expect(screen.queryByText('Socioeconomic situation')).not.toBeInTheDocument();
  expect(screen.queryByText('Class')).not.toBeInTheDocument();
  expect(screen.queryByText(/^History$/)).not.toBeInTheDocument();
  expect(screen.queryByText('What they want to feel')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /build voice card/i }));
  expect(screen.getByText(/Answer at least one question in plain words first/i)).toBeInTheDocument();
});

function claudeResponse(text) {
  const body = JSON.stringify({ content: [{ text }] });
  return Promise.resolve({
    ok: true,
    text: async () => body,
    json: async () => JSON.parse(body),
  });
}

test('rewrites a weak draft once and shows the score', async () => {
  localStorage.setItem('mp.active', JSON.stringify('generator'));
  localStorage.setItem('mp.activeClientId', JSON.stringify('c1'));
  localStorage.setItem('mp.clients', JSON.stringify([{
    id: 'c1',
    businessName: 'Harbor & Co',
    goal: 'Engagement',
    targetAudience: 'Independent cafe owners',
    mainOffer: 'Weeknight dinner series',
  }]));
  const replies = [
    'Who: cafe owners\nWhat they want to feel: respected',
    'Variant 1\nGeneric post about food.',
    'SCORE: 61\nWHY: The hook is generic.\nFIX: Name the quiet Tuesday.',
    'Variant 1\nTuesday is quiet. What do you cook when the room is empty?',
  ];
  global.fetch = jest.fn((url) => {
    const path = String(url);
    if (path.includes('/api/claude') && !path.includes('status')) return claudeResponse(replies.shift());
    if (path.includes('/api/studio')) return jsonResponse({ clients: [] });
    return jsonResponse({ configured: false, imageStudioUrl: '' });
  });
  render(<App />);
  expect(await screen.findByText(/including psychology/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));
  expect(await screen.findByText(/Score 61 out of 100/i)).toBeInTheDocument();
  expect(screen.getByText(/rewritten once/i)).toBeInTheDocument();
  expect(screen.getByText(/Tuesday is quiet/i)).toBeInTheDocument();
  expect(replies).toHaveLength(0);
});

test('keeps a draft that already scores 75 or higher', async () => {
  localStorage.setItem('mp.active', JSON.stringify('generator'));
  localStorage.setItem('mp.activeClientId', JSON.stringify('c1'));
  localStorage.setItem('mp.clients', JSON.stringify([{
    id: 'c1',
    businessName: 'Harbor & Co',
    goal: 'Sales',
    targetAudience: 'Independent cafe owners',
    mainOffer: 'Weeknight dinner series',
  }]));
  const replies = [
    'Who: cafe owners',
    'Variant 1\nThe dinner series is on Thursday. Reserve a seat.',
    'SCORE: 88\nWHY: It states the offer once and gives one next step.\nFIX: None',
  ];
  global.fetch = jest.fn((url) => {
    const path = String(url);
    if (path.includes('/api/claude') && !path.includes('status')) return claudeResponse(replies.shift());
    if (path.includes('/api/studio')) return jsonResponse({ clients: [] });
    return jsonResponse({ configured: false, imageStudioUrl: '' });
  });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /^generate$/i }));
  expect(await screen.findByText(/Score 88 out of 100/i)).toBeInTheDocument();
  expect(screen.getByText(/strong enough to keep/i)).toBeInTheDocument();
  expect(screen.queryByText(/rewritten once/i)).not.toBeInTheDocument();
  expect(replies).toHaveLength(0);
});

test('opens the plugin workspace from the studio navigation', () => {
  render(<App />);
  fireEvent.click(screen.getByText('Powerhouse Workflows'));
  expect(screen.getByRole('heading', { name: 'Powerhouse Workflows' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Run workflow' })).toBeDisabled();
});

test('shows dashboard quick actions and navigates core workflows', () => {
  render(<App />);
  expect(screen.getByTestId('qa-brand-analysis')).toBeInTheDocument();
  expect(screen.getByTestId('qa-image-generation')).toBeInTheDocument();
  expect(screen.getByTestId('qa-social-post-creator')).toBeInTheDocument();
  expect(screen.getByTestId('qa-article-blog-writer')).toBeInTheDocument();
  expect(screen.getByTestId('qa-campaign-calendar')).toBeInTheDocument();
  expect(screen.getByTestId('qa-results-logs')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /open brand analysis/i }));
  expect(screen.getByRole('heading', { name: 'Brand Analysis' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /home \/ dashboard/i }));
  fireEvent.click(screen.getByRole('button', { name: /open image generation/i }));
  expect(screen.getByRole('heading', { name: /^image generation$/i })).toBeInTheDocument();
  expect(screen.getByTestId('image-generation-studio')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /home \/ dashboard/i }));
  fireEvent.click(screen.getByRole('button', { name: /create social posts/i }));
  expect(screen.getByRole('heading', { name: /social post creator/i })).toBeInTheDocument();
  expect(screen.getByTestId('ghl-publish-panel')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /home \/ dashboard/i }));
  fireEvent.click(screen.getByRole('button', { name: /view results & logs/i }));
  expect(screen.getByRole('heading', { name: 'Results & Logs' })).toBeInTheDocument();
});

test('GhlPublishPanel shows Smart Web Advisors status, requires explicit selection for multi-page platforms, and warns on expired/unconnected platforms', () => {
  const swaStatus = {
    status: 'connected',
    connected: true,
    canPublish: true,
    socialScopesAuthorized: true,
    locationId: 'u6gEGJJZSrZ8FZKs6E62',
    locationName: 'Smart Web Advisors',
    platforms: ['google', 'facebook', 'instagram', 'pinterest'],
    expiredPlatforms: ['linkedin'],
    token: { sha256_12: 'd3cd66851e8d', source: 'GHL_LOCATION_PIT' },
    details: 'GHL Connected — Smart Web Advisors · 7 active of 10 linked social accounts.',
    accounts: [
      { id: 'g1', name: 'smart web advisors', platform: 'google', type: 'location', active: true, isExpired: false },
      { id: 'fb1', name: 'Blind Bean Roasters', platform: 'facebook', type: 'page', active: true, isExpired: false },
      { id: 'fb2', name: 'P2PMall', platform: 'facebook', type: 'page', active: true, isExpired: false },
      { id: 'fb3', name: 'Smart Web Advisors', platform: 'facebook', type: 'page', active: true, isExpired: false },
      { id: 'ig1', name: 'blindbeanroasters', platform: 'instagram', type: 'profile', active: true, isExpired: false },
      { id: 'ig2', name: 'smartwebadvisors', platform: 'instagram', type: 'profile', active: true, isExpired: false },
      { id: 'li1', name: 'Smart Web Advisors', platform: 'linkedin', type: 'page', active: false, isExpired: true },
      { id: 'pin1', name: 'Smart Web Advisors', platform: 'pinterest', type: 'profile', active: true, isExpired: false },
    ],
  };

  // Multi-account Facebook: must NOT silently pick Blind Bean Roasters; requires explicit selection
  const { rerender } = render(
    <GhlPublishPanel ghlStatus={swaStatus} postText="Test copy" platform="Facebook" clientName="" />
  );
  expect(screen.getByTestId('ghl-status-badge')).toHaveTextContent('GHL Connected — Smart Web Advisors');
  expect(screen.getByTestId('ghl-explicit-selection-notice')).toBeInTheDocument();
  expect(screen.getByTestId('ghl-account-fb1').querySelector('input')).not.toBeChecked();
  expect(screen.getByTestId('ghl-account-fb3').querySelector('input')).not.toBeChecked();
  expect(screen.getByRole('button', { name: /publish via ghl/i })).toBeDisabled();

  // Clicking explicit recommended button selects only Smart Web Advisors Facebook page
  fireEvent.click(screen.getByTestId('ghl-select-recommended'));
  expect(screen.getByTestId('ghl-account-fb3').querySelector('input')).toBeChecked();
  expect(screen.getByTestId('ghl-account-fb1').querySelector('input')).not.toBeChecked();
  expect(screen.getByRole('button', { name: /publish via ghl/i })).not.toBeDisabled();

  // Expired LinkedIn platform: warns accurately and checkbox is disabled
  rerender(<GhlPublishPanel ghlStatus={swaStatus} postText="Test copy" platform="LinkedIn" clientName="" />);
  expect(screen.getByTestId('ghl-platform-warning')).toHaveTextContent(/expired/i);
  expect(screen.getByTestId('ghl-account-li1').querySelector('input')).toBeDisabled();

  // Unconnected TikTok platform: warns accurately
  rerender(<GhlPublishPanel ghlStatus={swaStatus} postText="Test copy" platform="TikTok" clientName="" />);
  expect(screen.getByTestId('ghl-platform-warning')).toHaveTextContent(/not connected/i);

  // Single-account Pinterest matching Smart Web Advisors: auto-selected safely
  rerender(<GhlPublishPanel ghlStatus={swaStatus} postText="Test copy" platform="Pinterest" clientName="" />);
  expect(screen.getByTestId('ghl-account-pin1').querySelector('input')).toBeChecked();
});

test('ImageGenerationStudio shows Upload & Enhance controls, previews uploaded image, and renders enhanced output', async () => {
  const onCreated = jest.fn();
  const mockStatus = {
    status: 'connected',
    connected: true,
    healthyCount: 4,
    totalCount: 9,
    enhancement: {
      connected: true,
      status: 'connected',
      healthyLaneCount: 4,
      upscaleAvailable: true,
      img2imgAvailable: true,
      upscaleModel: 'RealESRGAN_x4plus.pth',
    },
  };

  global.fetch = jest.fn((url) => {
    if (String(url).includes('/api/image/templates')) {
      return jsonResponse({ templates: [] });
    }
    if (String(url).includes('/api/image/enhance')) {
      return jsonResponse({
        jobId: 'enh_test_1',
        operation: 'upscale',
        status: 'completed',
        image: {
          id: 'img_enh_1',
          imageUrl: '/api/image/file/img_enh_1',
          sourceImageId: 'src_enh_1',
          sourceImageUrl: '/api/image/file/src_enh_1',
          operation: 'upscale',
          operationLabel: 'Enhanced / Upscaled (4x)',
          lane: 'cmp170hx-zq8',
          model: 'RealESRGAN_x4plus.pth',
          sourceWidth: 128,
          sourceHeight: 128,
          width: 512,
          height: 512,
          latencyMs: 2200,
          sizeBytes: 65536,
          sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
          subject: 'Enhanced / Upscaled: sample.png',
        },
      });
    }
    return jsonResponse({});
  });

  render(
    <ImageGenerationStudio
      client={{ id: 'c1', businessName: 'Smart Web Advisors', industry: 'Advisory' }}
      imageStatus={mockStatus}
      images={[]}
      onImageCreated={onCreated}
    />
  );

  expect(screen.getByTestId('image-enhance-panel')).toBeInTheDocument();
  expect(screen.getByTestId('enhance-status-pill')).toHaveTextContent(/Upscale \+ AI Refresh/i);
  expect(screen.getByTestId('enhance-upscale-btn')).toBeDisabled();
  expect(screen.getByTestId('enhance-refresh-btn')).toBeDisabled();

  const fileInput = screen.getByTestId('enhance-file-input');
  const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'sample.png', { type: 'image/png' });
  fireEvent.change(fileInput, { target: { files: [file] } });

  expect(await screen.findByTestId('enhance-source-preview')).toBeInTheDocument();
  expect(screen.getByTestId('enhance-upscale-btn')).not.toBeDisabled();
  expect(screen.getByTestId('enhance-refresh-btn')).not.toBeDisabled();

  fireEvent.click(screen.getByTestId('enhance-upscale-btn'));
  expect(await screen.findByTestId('enhance-result')).toBeInTheDocument();
  expect(screen.getByTestId('enhance-result')).toHaveTextContent(/cmp170hx-zq8/);
  expect(screen.getByTestId('enhance-download-link')).toHaveAttribute('href', '/api/image/file/img_enh_1');
  expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'img_enh_1', operation: 'upscale' }));
});

test('business development is hidden unless the default-off flag is enabled', () => {
  render(<App />);
  expect(screen.queryByText('Business Development')).not.toBeInTheDocument();
});

test('business development navigation appears when the local flag is enabled', () => {
  localStorage.setItem('mp.feature.bizdev', '1');
  render(<App />);
  expect(screen.getByText('Business Development')).toBeInTheDocument();
});
