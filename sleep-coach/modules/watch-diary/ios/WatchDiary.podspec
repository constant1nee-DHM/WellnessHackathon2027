Pod::Spec.new do |s|
  s.name           = 'WatchDiary'
  s.version        = '0.1.0'
  s.summary        = 'Receives diary features from the watch over WatchConnectivity'
  s.description    = 'Receives diary features from the watch over WatchConnectivity and sends today\'s action back.'
  s.license        = 'MIT'
  s.author         = 'Sleep Coach'
  s.homepage       = 'https://example.com'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WatchConnectivity'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
