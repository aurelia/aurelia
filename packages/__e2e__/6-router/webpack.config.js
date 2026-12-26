const { resolve } = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');

/** @returns {import('webpack').Configuration} */
module.exports = function (env) {
  return {
    stats: 'errors-only', // Show only errors in the console; reduce noise during tests
    target: 'web',
    mode: env.WEBPACK_SERVE ? 'development' : 'production',
    entry: './src/index.ts',
    optimization: {
      minimize: false,
      concatenateModules: false,
    },
    performance: {
      hints: false,
    },
    output: {
      path: resolve(__dirname, 'dist'),
      filename: '[name].js',
    },
    devtool: false,
    devServer: {
      port: process.env.APP_PORT ?? 9006,
      historyApiFallback: true
    },
    resolve: {
      extensions: ['.ts', '.js'],
      modules: ['.', 'node_modules'],
    },
    module: {
      rules: [
        { test: /\.ts$/i, use: ['ts-loader'], exclude: /node_modules/ },
        { test: /[/\\]src[/\\].+\.html$/i, use: 'html-loader', exclude: /node_modules/ },
      ]
    },
    plugins: [
      new HtmlWebpackPlugin({ template: 'index.ejs' })
    ]
  };
};
